// Production build: Vite bundles the React app into dist/ (hashed chunks under
// assets/app/), the static directories and the classic head scripts are copied
// over, and everything that ships as script is minified and obfuscated.
// Run: npm run build
import { transform } from "esbuild";
import { randomBytes } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build as viteBuild, createLogger } from "vite";
import { generateManifest, definesFor } from "./runtime-manifest.mjs";
import { runPostbuild } from "./postbuild.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const ASSETS = join(ROOT, "assets");

// The classic scripts index.html loads before the bundle. They stay classic
// (no import/export) because they run first and share state through globals.
const HEAD_SCRIPTS = ["b.config.js", "b.appearance.js", "b.glyphs.js", "b.monitor.js"];

const salt = randomBytes(8).toString("hex");

// --svg (the SVG build): the app bundle is emitted as a single classic IIFE
// script instead of ES modules. See buildApp().
const svgMode = process.argv.includes("--svg");

// Document-relative paths are the default now (and --relative-paths keeps
// meaning the same): quoted "/assets/…", "/controller/…", "/scramjet/…"
// become "./assets/…" so they resolve against the document instead of the
// host's root. The static build is routinely served from a sub-path (GitHub
// Pages serves this repo at /watch/), where root-absolute references 404 —
// the service worker's importScripts included. The Vite bundle is already
// document-relative, but the head scripts are not. It has to happen here,
// before obfuscation packs every string into an encoded array that nothing
// downstream can read.
const relativePaths = !svgMode || process.argv.includes("--relative-paths");
const QUOTED_ABSOLUTE = /(["'`])\/(assets|controller|scramjet)\//g;

// The anti-evasion pass (scripts/postbuild.mjs) runs on both builds; svg skips
// only the obfuscation step. `portable` marks the builds whose paths must stay
// document-relative for a deep CDN folder (the SVG build, and any --relative
// build).
const target = svgMode ? "svg" : "normal";
const portable = relativePaths || svgMode;

// Rolled once per build, BEFORE vite runs, so the app bundle is compiled
// against this build's nonce runtime paths (vite `define` below) rather than
// having them patched into already-obfuscated strings afterward. Kept in memory
// and handed straight to the post-build pass — never written to disk, so a
// nonce can't leak into the repo. engine.ts falls back to today's literals when
// the define is absent (npm run dev, vitest).
const runtimeManifest = generateManifest();
const runtimeDefine = definesFor(runtimeManifest);

async function minifyJS(code) {
  const result = await transform(code, {
    minify: true,
    target: "es2022",
    legalComments: "none",
  });
  return result.code;
}

async function minifyCSS(src) {
  const code = readFileSync(src, "utf8");
  const result = await transform(code, {
    loader: "css",
    minify: true,
    legalComments: "none",
  });
  return result.code;
}

// --- Bundle the React app (dist/index.html + dist/assets/app/*) ---
// vite.config.ts has base "./" and assetsDir "assets/app", and empties dist/.
//
// In svg mode (build-svg.mjs --svg) the output is one classic IIFE script and
// the entry tag becomes a plain <script src> at the end of <body>. The SVG
// build parses the page as XML inside a <foreignObject>, where module scripts
// are not run (verified in Chrome: the entry loads but #root stays empty). An
// IIFE can't be code-split, so dynamic imports are inlined, and the CSS goes to
// one style.css because Vite drops per-chunk CSS for IIFE output.
async function buildApp() {
  // index.html loads the head scripts, scramjet and the controller as classic
  // scripts on purpose; Vite warns about every one of them.
  const logger = createLogger("warn");
  const warn = logger.warn;
  logger.warn = (message, options) => {
    if (message.includes("can't be bundled without type=\"module\"")) return;
    // svg mode only: Vite's dynamic-import preload helper mentions import.meta,
    // which the IIFE output turns into {}. The helper guards it, so it is inert.
    if (message.includes("EMPTY_IMPORT_META")) return;
    warn(message, options);
  };
  await viteBuild({
    customLogger: logger,
    root: ROOT,
    configFile: join(ROOT, "vite.config.ts"),
    mode: svgMode ? "svg" : "production",
    logLevel: "warn",
    // This build's nonce runtime paths, baked into the bundle. engine.ts reads
    // __BREEZE_RUNTIME__ and falls back to today's literals when it is absent
    // (dev server, vitest), so source stays nonce-free.
    define: { __BREEZE_RUNTIME__: JSON.stringify(runtimeDefine) },
    build: svgMode
      ? { cssCodeSplit: false, rollupOptions: { output: { format: "iife" } } }
      : {},
  });
  if (svgMode) {
    const path = join(DIST, "index.html");
    const html = readFileSync(path, "utf8");
    // Vite hoists the entry into <head>, and an XML document ignores `defer`,
    // so the script would run before #root is parsed. Move it to the end of
    // <body>, where a module script would have run anyway.
    const entry = /[ \t]*<script type="module"( crossorigin)? src="([^"]+)"><\/script>\n?/;
    const match = html.match(entry);
    if (!match) throw new Error("svg build: could not find the module entry tag in dist/index.html");
    const tag = `<script src="${match[2]}"></script>\n`;
    writeFileSync(path, html.replace(entry, "").replace("</body>", `${tag}</body>`));
  }
}

if (existsSync(DIST)) rmSync(DIST, { recursive: true });
await buildApp();

// b.appearance.js swaps the accent by editing <link id="colorlink"> and anchors
// the custom-accent <style> after it. Vite inlines and drops a plain stylesheet
// link (index.html marks it vite-ignore), which silently kills every accent, so
// a build without the link must not ship.
if (!/\bid=["']colorlink["']/.test(readFileSync(join(DIST, "index.html"), "utf8"))) {
  throw new Error('build: dist/index.html has no id="colorlink" link; accents would do nothing. Keep vite-ignore on it in index.html.');
}

// --- Copy static assets that don't need processing ---
// assets/legacy is the Scramjet 1.1.0 engine; postbuild.mjs ships it untouched.
const copyDirs = ["assets/img", "assets/fonts", "assets/vendor", "assets/json", "assets/extensions",
                  "assets/icons", "assets/legacy", "scramjet", "controller"];
for (const dir of copyDirs) {
  const src = join(ROOT, dir);
  if (existsSync(src)) cpSync(src, join(DIST, dir), { recursive: true });
}
// sw.js
if (existsSync(join(ROOT, "sw.js"))) {
  cpSync(join(ROOT, "sw.js"), join(DIST, "sw.js"));
}

// --- Minify the app chunks (obfuscation moved to the post-build pass) ---
// Obfuscation now happens in scripts/postbuild.mjs, AFTER the global rename and
// id/class rotation — the obfuscator must run last so those rewrites end up in
// the string array rather than as plain text. Here we only minify (and, for the
// portable build, make the quoted absolute asset paths document-relative before
// the string array would hide them).
const appDir = join(DIST, "assets/app");
for (const file of readdirSync(appDir).filter((f) => f.endsWith(".js"))) {
  let code = await minifyJS(readFileSync(join(appDir, file), "utf8"));
  if (relativePaths) code = code.replace(QUOTED_ABSOLUTE, "$1./$2/");
  writeFileSync(join(appDir, file), code);
}

// --- Head scripts: fixed names, index.html loads them by path ---
mkdirSync(join(DIST, "assets/js"), { recursive: true });
for (const file of HEAD_SCRIPTS) {
  let code = await minifyJS(readFileSync(join(ASSETS, "js", file), "utf8"));
  if (relativePaths) code = code.replace(QUOTED_ABSOLUTE, "$1./$2/");
  writeFileSync(join(DIST, "assets/js", file), code);
}

// --- Color themes: minify but keep original names (swapped dynamically by JS) ---
const colorsDir = join(ASSETS, "css/colors");
mkdirSync(join(DIST, "assets/css/colors"), { recursive: true });
for (const file of readdirSync(colorsDir).filter((f) => f.endsWith(".css"))) {
  const minified = await minifyCSS(join(colorsDir, file));
  writeFileSync(join(DIST, "assets/css/colors", file), minified);
}
if (!existsSync(join(DIST, "assets/css/colors/default.css"))) {
  throw new Error("build: dist/assets/css/colors/default.css is missing");
}

// --- Anti-evasion post-build pass (rename globals, rotate ids/classes, scrub
// fingerprints + wasm, rename vendor dirs/files/sw, obfuscate [normal only],
// guard). Shared by both builds; see scripts/postbuild.mjs. ---
await runPostbuild({ distDir: DIST, target, manifest: runtimeManifest, portable });

// --- Write manifest ---
const allFiles = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(join(dir, entry.name));
    else allFiles.push(relative(DIST, join(dir, entry.name)));
  }
}
walk(DIST);
allFiles.sort();

const manifest = {
  version: 3,
  buildSalt: salt,
  relativePaths,
  svg: svgMode,
  builtAt: new Date().toISOString(),
  files: allFiles,
};
writeFileSync(join(DIST, ".breeze-build.json"), JSON.stringify(manifest, null, 2));

console.log(`[build] wrote ${allFiles.length} files to dist/ (salt: ${salt})`);
