// Anti-evasion post-build pass (ported from cherri-v3's build/postbuild.mjs,
// adapted to breeze and trimmed). Runs at the end of scripts/build.mjs for
// BOTH builds, parameterised by target:
//   - normal (dist/): every pass, plus obfuscation of the app + head chunks.
//   - svg   (dist/ for the CDN wrap): every pass EXCEPT obfuscation.
//
// Why svg skips obfuscation: scripts/build-svg.mjs re-bundles the whole graph
// into one classic IIFE afterwards, and the obfuscator turns dynamic-import
// specifiers into computed expressions esbuild can no longer statically
// resolve, so the imports survive as runtime fetches to chunks the rebundle
// then deletes — a white screen. The rename/scrub/rotation layers below carry
// through the rebundle untouched, so the SVG build leans on those.
//
// The closed shadow-root mount cherri uses is deliberately NOT ported: breeze's
// "Disguise text" feature (assets/js/b.glyphs.js) walks the light DOM, and a
// shadow root would hide the whole app from it.
//
// Ordering matters and is load-bearing:
//   1. renameGlobals   — before obfuscation, so window.$scramjet* becomes a
//      nonce property the obfuscator then carries verbatim; run on the app
//      bundle AND the vendored runtimes so both sides of the member access
//      agree. (cherri documents the same.)
//   2. id/class rotation — before obfuscation, so the rewritten strings end up
//      inside the string array instead of as plain text.
//   3. runtime-path indirection — before the scrub, so a scrubbed "/scramjet/"
//      default is rewritten to a nonce dir rather than mangled in place.
//   4. obfuscate (normal only).
//   5. fingerprint scrub — after obfuscation, so the guard measures the final
//      bytes. The scrub is a CONSISTENT cross-file rename: the Scramjet
//      Controller's config keys (`scramjetPath`, `scramjetConfig`) live both in
//      the app bundle's object literal and in controller.api.js's property
//      access, and renaming "scramjet" to the same nonce in both keeps them
//      matched across the realm boundary. The wasm scrub (scrubWasm) is
//      length-preserving so it can overwrite in place without shifting bytes.
//   6. rename vendor dirs/files + sw, then guard the finished tree.
import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import * as esbuild from "esbuild";
import JavaScriptObfuscator from "javascript-obfuscator";
import { GLOBAL_NAMES, VENDOR_FILES } from "./runtime-manifest.mjs";

// Matches scripts/build.mjs's original options exactly (the string-array
// transforms that cost the most at runtime are left off; strings still ship
// base64-encoded so none appear as plain text). Exported so build.mjs has one
// source of truth.
export const OBFUSCATOR_OPTIONS = {
  compact: true,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  simplify: true,
  numbersToExpressions: false,
  controlFlowFlattening: false,
  selfDefending: false,
  deadCodeInjection: false,
  transformObjectKeys: false,
  splitStrings: false,
  stringArray: true,
  stringArrayThreshold: 1,
  stringArrayEncoding: ["base64"],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayIndexShift: true,
  stringArrayCallsTransform: false,
  stringArrayWrappersCount: 0,
  unicodeEscapeSequence: false,
  target: "browser",
};

function obfuscate(code, sourceType) {
  return JavaScriptObfuscator.obfuscate(code, { ...OBFUSCATOR_OPTIONS, sourceType }).getObfuscatedCode();
}

// The Scramjet 1.1.0 engine (the "Scramjet 1.1.0" proxy setting). It ships
// exactly as vendored: no global rename, no scrub, no obfuscation. None of the
// passes below walk it, and the guard skips it. It cannot share the 2.x nonces
// anyway: its service worker, controller and in-page client all call the 1.x
// globals and IndexedDB names by their real spelling.
export const LEGACY_DIR = join("assets", "legacy");

const isJsLike = (name) => /\.(js|mjs|cjs)$/.test(name);
const isMap = (name) => name.endsWith(".map");
const isTest = (name) => /\.test\.[cm]?[jt]sx?$/.test(name);

function walk(dir, test) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, test));
    else if (entry.isFile() && test(entry.name)) out.push(full);
  }
  return out;
}

function escapeRegex(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function rewriteFile(path, transform) {
  if (!existsSync(path)) return;
  const before = readFileSync(path, "utf8");
  const after = transform(before);
  if (after !== before) writeFileSync(path, after, "utf8");
}

export async function runPostbuild({ distDir, target, manifest, portable }) {
  const lead = portable ? "" : "/";
  const scramjetSrc = join(distDir, "scramjet");
  const controllerSrc = join(distDir, "controller");
  const appDir = join(distDir, "assets", "app");
  const headDir = join(distDir, "assets", "js");
  const vendorDir = join(distDir, "assets", "vendor");
  const indexHtml = join(distDir, "index.html");
  const swJs = join(distDir, "sw.js");

  // ---- passes -------------------------------------------------------------

  const renameGlobals = (source) => {
    let out = source;
    for (const name of [...GLOBAL_NAMES].sort((a, b) => b.length - a.length)) {
      const re = new RegExp(`(?<![A-Za-z0-9_$])${escapeRegex(name)}(?![A-Za-z0-9_$])`, "g");
      out = out.replace(re, manifest.globals[name]);
    }
    return out;
  };

  // remapIds rewrites ids that appear as JS/HTML string literals (quote-
  // prefixed): index.html's id="launch-screen", and every getElementById in the
  // bundle. launch-screen is also the element's class, so the SAME quote-prefix
  // match rewrites class="launch-screen" too — which is exactly why the nonce
  // for the id and the class must be identical (runtime-manifest reconciles
  // them). The CSS side is remapIdsCss / remapClassesCss below.
  const remapIds = (source) => {
    let out = source;
    for (const id of Object.keys(manifest.ids).sort((a, b) => b.length - a.length)) {
      out = out.replace(new RegExp(`(["'\`])${escapeRegex(id)}(?![A-Za-z0-9_-])`, "g"), `$1${manifest.ids[id]}`);
    }
    return out;
  };

  // The id-selector counterpart. Without it index.html would ship
  // id="_nonce" while the inline `#launch-screen` selector still said the old
  // name — the cherri desync that collapsed the shell. breeze keeps the splash
  // CSS inline in index.html, so (unlike cherri) these run on index.html too.
  const remapIdsCss = (source) => {
    let out = source;
    for (const id of Object.keys(manifest.ids).sort((a, b) => b.length - a.length)) {
      out = out.replace(new RegExp(`#${escapeRegex(id)}(?![A-Za-z0-9_-])`, "g"), `#${manifest.ids[id]}`);
    }
    return out;
  };

  const remapClasses = (source) => {
    let out = source;
    for (const name of Object.keys(manifest.classes).sort((a, b) => b.length - a.length)) {
      out = out.replace(new RegExp(`(?<![A-Za-z0-9_-])${escapeRegex(name)}(?![A-Za-z0-9_-])`, "g"), manifest.classes[name]);
    }
    return out;
  };

  // The vendor runtime dirs/files, as the paths appear in text before renaming.
  // engine.ts already carries nonce paths (baked via the __BREEZE_RUNTIME__
  // define), so this is a no-op there; it exists for index.html's eager
  // <script src> tags, sw.js's importScripts, and the dead default paths inside
  // the vendored controller.api.js. `(\.?)` keeps a doc-relative "./scramjet/…"
  // relative and makes a root-absolute "/scramjet/…" follow `lead`.
  const runtimePaths = [
    ["scramjet/scramjet.wasm", `${manifest.scramjetDir}/${manifest.files["scramjet.wasm"]}`],
    ["scramjet/scramjet.js", `${manifest.scramjetDir}/${manifest.files["scramjet.js"]}`],
    ["controller/controller.inject.js", `${manifest.controllerDir}/${manifest.files["controller.inject.js"]}`],
    ["controller/controller.api.js", `${manifest.controllerDir}/${manifest.files["controller.api.js"]}`],
    ["controller/controller.sw.js", `${manifest.controllerDir}/${manifest.files["controller.sw.js"]}`],
  ];
  const remapRuntimePaths = (source) => {
    let out = source;
    for (const [orig, nonce] of runtimePaths) {
      const re = new RegExp(`(\\.?)/${escapeRegex(orig)}(?![A-Za-z0-9_.])`, "g");
      out = out.replace(re, (_m, dot) => (dot ? `./${nonce}` : `${lead}${nonce}`));
    }
    return out;
  };

  const fpSorted = Object.keys(manifest.fingerprints).sort((a, b) => b.length - a.length);
  const remapFingerprints = (source) => {
    let out = source;
    for (const literal of fpSorted) out = out.split(literal).join(manifest.fingerprints[literal]);
    return out;
  };

  const scrubWasm = (path) => {
    if (!existsSync(path)) return 0;
    const buf = readFileSync(path);
    let hits = 0;
    for (const literal of fpSorted) {
      const needle = Buffer.from(literal);
      let replacement = manifest.fingerprints[literal];
      // Length parity is mandatory: the wasm is overwritten in place, so a
      // shorter/longer token would shift every following byte and corrupt the
      // module. sameLengthToken already matches, but pad/clip defensively.
      if (replacement.length < literal.length) replacement += "_".repeat(literal.length - replacement.length);
      else if (replacement.length > literal.length) replacement = replacement.slice(0, literal.length);
      const rep = Buffer.from(replacement);
      if (needle.length !== rep.length) continue;
      for (let idx = buf.indexOf(needle); idx !== -1; idx = buf.indexOf(needle, idx + rep.length)) {
        rep.copy(buf, idx);
        hits++;
      }
    }
    if (hits) writeFileSync(path, buf);
    return hits;
  };

  // ---- file sets ----------------------------------------------------------

  const appJs = walk(appDir, isJsLike);
  const headJs = walk(headDir, (n) => isJsLike(n) && !isTest(n));
  const vendorMjs = walk(vendorDir, (n) => isJsLike(n) && !isTest(n));
  const runtimeJs = [...walk(scramjetSrc, isJsLike), ...walk(controllerSrc, isJsLike), swJs].filter(existsSync);
  // Everything that ships as script and so has to agree on the nonces. The app
  // bundle, the classic head scripts, the vendored proxy runtimes and the
  // dynamically-imported vendor modules (scramjet-utils.mjs reads window.$scramjet
  // and the SCRAMJETCLIENT symbol — renaming only the runtime would desync it).
  const shippedJs = [...appJs, ...headJs, ...vendorMjs, ...runtimeJs];
  const appCss = walk(appDir, (n) => n.endsWith(".css"));

  // 0. strip comments from the vendored bundles. They ship with their
  // bundler's trailing `//# sourceMappingURL=controller.inject.js.map` and
  // `// node_modules/.pnpm/@mercuryworkshop+epoxy-tls@…` comments, which name
  // the original files and dependencies in plain text (a dead reference AND a
  // signature). A textual strip is unsafe: scramjet.js is one minified line and
  // carries "//# sourceMappingURL=" / "// node_modules/" as string DATA, which a
  // regex would eat to end-of-file. esbuild strips comments through a real parse
  // and leaves identifiers (the globals below) alone. The app chunks are
  // obfuscated and the head scripts were minified with legalComments:none, so
  // only the vendor files need this.
  for (const path of [...runtimeJs, ...vendorMjs]) {
    const src = readFileSync(path, "utf8");
    const out = (await esbuild.transform(src, { loader: "js", legalComments: "none", minifyWhitespace: true })).code;
    if (out !== src) writeFileSync(path, out, "utf8");
  }

  // 1. globals, everywhere.
  for (const path of shippedJs) rewriteFile(path, renameGlobals);
  rewriteFile(indexHtml, renameGlobals);

  // 2. id/class rotation. Strings in app + head JS and index.html; selectors in
  // the inline splash CSS (index.html) and any app stylesheet. Vendor runtimes
  // are left out — they cannot reference our ids, and a blanket string rename
  // there risks clobbering an unrelated literal (cherri hit this with "root").
  for (const path of [...appJs, ...headJs]) {
    rewriteFile(path, remapIds);
    rewriteFile(path, remapClasses);
  }
  rewriteFile(indexHtml, remapIds);
  rewriteFile(indexHtml, remapClasses);
  rewriteFile(indexHtml, remapIdsCss);
  for (const path of appCss) {
    rewriteFile(path, remapClasses);
    rewriteFile(path, remapIdsCss);
  }

  // 3. runtime-path indirection, everywhere (+ index.html's eager tags).
  for (const path of shippedJs) rewriteFile(path, remapRuntimePaths);
  rewriteFile(indexHtml, remapRuntimePaths);

  // 3b. fingerprint scrub of the app + head scripts, BEFORE obfuscation. The
  // obfuscator moves string literals into an encoded table, which the scrub can
  // no longer read: a key written as {scramjetPath} would be renamed while the
  // rt.scramjetPath that reads it (now a table lookup) kept the old name, and
  // the lookup came back undefined ("/undefined" as the proxy's script URL).
  for (const path of [...appJs, ...headJs]) rewriteFile(path, remapFingerprints);

  // 4. obfuscate app chunks (module) + head scripts (classic), normal only.
  let obfuscated = 0;
  if (target !== "svg") {
    for (const path of appJs) {
      rewriteFile(path, (code) => obfuscate(code, "module"));
      obfuscated++;
    }
    for (const path of headJs) {
      rewriteFile(path, (code) => obfuscate(code, "script"));
      obfuscated++;
    }
  }

  // 5. fingerprint scrub of the files that are not obfuscated (the app and head
  // scripts were done in 3b), then the page and the wasm.
  for (const path of [...vendorMjs, ...runtimeJs]) rewriteFile(path, remapFingerprints);
  rewriteFile(indexHtml, remapFingerprints);
  const wasmHits = scrubWasm(join(scramjetSrc, "scramjet.wasm"));

  // Drop sourcemaps / stray test files before renaming so they cannot leak the
  // original names.
  for (const path of [...walk(distDir, isMap), ...walk(distDir, isTest)]) rmSync(path);

  // 6. rename vendor files, then the dirs and the worker.
  const renameVendorFiles = (dir, originals) => {
    for (const original of originals) {
      const from = join(dir, original);
      if (existsSync(from)) renameSync(from, join(dir, manifest.files[original]));
    }
  };
  // The scrub (step 5) rewrote every import specifier naming a vendor module
  // (./scramjet-utils.mjs -> ./<nonce>-utils.mjs), so the file takes the same
  // new name or the import 404s and the proxy never starts.
  for (const path of vendorMjs) {
    const base = path.slice(path.lastIndexOf("/") + 1);
    const scrubbed = remapFingerprints(base);
    if (scrubbed !== base) renameSync(path, join(dirname(path), scrubbed));
  }
  renameVendorFiles(scramjetSrc, VENDOR_FILES.scramjet);
  renameVendorFiles(controllerSrc, VENDOR_FILES.controller);
  if (existsSync(scramjetSrc)) renameSync(scramjetSrc, join(distDir, manifest.scramjetDir));
  if (existsSync(controllerSrc)) renameSync(controllerSrc, join(distDir, manifest.controllerDir));
  if (existsSync(swJs)) renameSync(swJs, join(distDir, manifest.swFile));

  // ---- guards: fail the build if any signature survives --------------------

  const problems = guard({ distDir, manifest });
  if (problems.length) {
    console.error(`postbuild[${target}]: signatures survived the pass:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }

  console.log(
    `postbuild[${target}]: renamed ${GLOBAL_NAMES.length} global(s) across ${shippedJs.length} file(s), ` +
      `scrubbed ${fpSorted.length} fingerprint literal(s) (${wasmHits} in wasm), obfuscated ${obfuscated} chunk(s), ` +
      `runtime -> ${manifest.scramjetDir}/, ${manifest.controllerDir}/, ${manifest.swFile}, prefix ${manifest.proxyPrefix}`,
  );
}

// Reads the finished tree and reports every original signature still present in
// a file that actually ships (sourcemaps are gone; .breeze-build.json is not
// written yet). Scoped to the file kinds a byte-level filter can read.
function guard({ distDir, manifest }) {
  const problems = [];
  const legacyDir = join(distDir, LEGACY_DIR);
  const files = walk(distDir, (n) => /\.(js|mjs|cjs|css|html)$/.test(n) && !isMap(n)).filter(
    (path) => !path.startsWith(legacyDir + "/"),
  );

  const globalRes = GLOBAL_NAMES.map((name) => ({
    name,
    re: new RegExp(`(?<![A-Za-z0-9_$])${escapeRegex(name)}(?![A-Za-z0-9_$])`),
  }));
  const fpList = Object.keys(manifest.fingerprints);
  // Original vendor paths/filenames. "controller" is too common to match bare,
  // so only the full path/file forms are checked.
  const vendorStrings = [
    "/scramjet/",
    "/controller/",
    "scramjet.js",
    "scramjet.wasm",
    "controller.api.js",
    "controller.inject.js",
    "controller.sw.js",
  ];
  const idClassOriginals = [...new Set([...Object.keys(manifest.ids), ...Object.keys(manifest.classes)])];

  for (const path of files) {
    const rel = path.slice(distDir.length + 1);
    const text = readFileSync(path, "utf8");
    for (const { name, re } of globalRes) if (re.test(text)) problems.push(`${rel}: original global ${name}`);
    for (const lit of fpList) if (text.includes(lit)) problems.push(`${rel}: fingerprint literal ${JSON.stringify(lit)}`);
    for (const s of vendorStrings) if (text.includes(s)) problems.push(`${rel}: original vendor path ${s}`);
    for (const token of idClassOriginals) {
      if (new RegExp(`(?<![A-Za-z0-9_-])${escapeRegex(token)}(?![A-Za-z0-9_-])`).test(text)) {
        problems.push(`${rel}: un-rotated id/class ${token}`);
      }
    }
  }

  // The worker must have been renamed off sw.js.
  if (existsSync(join(distDir, "sw.js"))) problems.push("sw.js was not renamed");

  // Accents edit this link (assets/js/b.appearance.js); a build without it
  // silently kills every accent.
  const indexHtml = join(distDir, "index.html");
  if (existsSync(indexHtml) && !/\bid=["']colorlink["']/.test(readFileSync(indexHtml, "utf8"))) {
    problems.push('index.html has no id="colorlink"');
  }

  // A scrubbed literal in a shipped file's NAME would break every import of it
  // (the scrub rewrites import specifiers but renames no file by itself). App
  // chunks are hash-named so that passes; vendor modules are renamed in step 6.
  for (const sub of ["app", "vendor"]) {
    for (const path of walk(join(distDir, "assets", sub), isJsLike)) {
      const base = path.slice(path.lastIndexOf("/") + 1);
      if (remapNameHasFp(base, manifest)) problems.push(`assets/${sub} file name contains a scrubbed literal: ${base}`);
    }
  }

  // A fingerprint still in the wasm (binary indexOf, not the text scan above).
  const wasmPath = join(distDir, manifest.scramjetDir, manifest.files["scramjet.wasm"]);
  if (existsSync(wasmPath)) {
    const buf = readFileSync(wasmPath);
    for (const lit of fpList) {
      if (buf.indexOf(Buffer.from(lit)) !== -1) problems.push(`scramjet.wasm: fingerprint literal ${JSON.stringify(lit)}`);
    }
  }

  return problems;
}

function remapNameHasFp(name, manifest) {
  for (const literal of Object.keys(manifest.fingerprints)) if (name.includes(literal)) return true;
  return false;
}
