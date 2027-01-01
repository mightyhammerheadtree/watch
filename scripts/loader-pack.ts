// Turns a finished svg/ build into what a loader mirror publishes:
//
//   index.svg, index.html   the static page of a copy (scripts/loader/page.js); either is a whole copy by itself
//   <worker>.js             the loader worker (scripts/loader/sw.js), and the wisp
//                           prober (scripts/loader/shared.js) run from the same file as a SharedWorker
//   m.draft.json            the manifest, still unsigned, and the keys it must
//                           verify with (scripts/loader-sign.ts turns it into m.json)
//   b/                      the build itself, untouched
//
//   bun scripts/loader-pack.ts [--out svg] [--profile prod] [--config backends.json]
//
// Run by build-svg.mjs, last, for a profile with a `loader` block (after
// build.mjs and its postbuild pass have named every file), and by hand for the
// simulator (README, "Rehearsing it").
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as esbuild from "esbuild";
import { FORMAT, sha256 } from "./loader/manifest.mjs";
import { hide } from "./loader/sources.mjs";
import { arg, loaderConf } from "./loader-conf.ts";

const root = resolve(import.meta.dir, "..");
const out = resolve(root, arg("out") || "svg");
const configPath = resolve(root, arg("config") || "backends.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const profile = arg("profile") || (typeof config.default === "string" ? config.default : "prod");
const die = (msg: string): never => {
  console.error(`[loader-pack] ${msg}`);
  process.exit(1);
};
const conf = (() => {
  try {
    return loaderConf(configPath, profile);
  } catch (e) {
    return die(e instanceof Error ? e.message : String(e));
  }
})();
// build-svg.mjs asks this before it builds, so a bad block fails in a second.
if (process.argv.includes("--check")) {
  console.log(`[loader-pack] profile "${profile}": loader worker ${conf.worker}, ${conf.keys.length} key(s), ${conf.wisp.length} wisp server(s), ${conf.homes.length} home(s)`);
  process.exit(0);
}

if (!existsSync(join(out, "index.svg"))) die(`no build in ${out}`);
if (existsSync(join(out, "b"))) die(`${out} is already packed`);

// Everything the build wrote moves under b/, so the root is free for the
// loader's own files under the same names (index.svg, index.html).
const DIR = "b/";
const built = readdirSync(out);
if (built.includes(conf.worker)) die(`the build already has a file called ${conf.worker}: pick another "worker" name`);
// The build's own worker is the one script at its root: postbuild renames
// sw.js to a fresh name every build, and nothing else is a script up there.
const scripts = built.filter((name) => name.endsWith(".js"));
if (scripts.length !== 1) die(`expected the build's worker to be the one .js file at its root, found ${scripts.length ? scripts.join(", ") : "none"}`);
const sw = scripts[0]!;
// A literal path only: the embedded Scramjet 1.x worker writes importScripts()
// calls with ${…} paths into the code it hands proxied workers, which is text.
if (/\bimportScripts\(\s*(["'])[^"'$`]*\1\s*\)/.test(readFileSync(join(out, sw), "utf8")))
  die(`${sw} still calls importScripts(): a payload cannot import (build-svg.mjs inlines them for loader profiles)`);
// Folders with a worker of their own (blox/: the Roblox host page). A copy
// cannot serve their worker script, so it sends navigations there to a file
// host at the commit (sw.js `awayTo`).
const away = built.filter((name) => statSync(join(out, name)).isDirectory() && existsSync(join(out, name, "sw.js"))).map((name) => `${name}/`);
mkdirSync(join(out, DIR));
for (const name of built) renameSync(join(out, name), join(out, DIR, name));

function walk(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}
const files: Record<string, [string, number]> = {};
for (const path of walk(join(out, DIR)).sort()) {
  const bytes = readFileSync(join(out, DIR, path));
  files[path] = [await sha256(bytes), bytes.length];
}

const docs = ["index.svg", "index.html"].filter((d) => files[d]);
const texts = docs.map((d) => readFileSync(join(out, DIR, d), "utf8"));
const awayFile = (path: string) => away.some((dir) => path.startsWith(dir));
// The boot set is what a first visit must have before the page can be shown:
// the documents, the worker script, and every file a document names. The rest
// (images, the proxy's runtime, extensions) is fetched when it is asked for.
const named = Object.keys(files).filter((path) => !awayFile(path) && texts.some((t) => t.includes(`"${path}"`) || t.includes(`"./${path}"`)));
const boot = [...new Set([...docs, sw, ...named])];
// What is fetched in the background after that, so a copy can go on working
// with every source gone: the app's chunks, fonts, catalogs and the proxy's
// runtime. Left to be fetched as they are used: the game pictures (most of a
// build's size), the extensions and the Scramjet 1.x engine a setting picks,
// and the folders a copy sends away.
const warm = Object.keys(files).filter(
  (path) => !boot.includes(path) && !awayFile(path) && !/^(assets\/img|assets\/extensions|assets\/legacy)\//.test(path) && path !== "robots.txt",
);

// Names this build in logs and in the manifest: the commit it was built from,
// as build-svg prints it.
function buildId(): string {
  if (process.env.BUILD_ID) return process.env.BUILD_ID;
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const dirty = execSync("git status --porcelain -uno", { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "dev";
  }
}
const id = buildId();
const { worker, keys, ...open } = conf;
const src = { ...open, wisp: open.wisp.map(hide) };
// ref and seq are the sign step's: the commit is not known until the files
// are committed, and the sequence is the moment of publishing.
writeFileSync(join(out, "m.draft.json"), JSON.stringify({ keys, manifest: { v: FORMAT, id, dir: DIR, sw, docs, boot, warm, away, src, files } }));

const bundle = async (file: string, target: string, define: unknown) =>
  (
    await esbuild.build({
      entryPoints: [resolve(import.meta.dir, file)],
      bundle: true,
      format: "iife",
      target,
      minify: true,
      write: false,
      define: { __CONF__: JSON.stringify(define) },
    })
  ).outputFiles[0]!.text.trim();
// One file, two workers: registered, it is the loader; started with
// new SharedWorker(), it is the wisp prober. A third file would be one more
// thing a copy has to upload, and the only one it could lose.
const workerConf = { keys, ...src };
writeFileSync(
  join(out, worker),
  `if(typeof ServiceWorkerGlobalScope<"u"&&self instanceof ServiceWorkerGlobalScope){${await bundle("loader/sw.js", "es2022", workerConf)}}else{${await bundle("loader/shared.js", "es2022", workerConf)}}\n`,
);

const entry = "index.svg";
// The page's script sits in its markup, where no host is spelled out: its
// addresses are hidden the way the wisp ones are everywhere.
const pageConf = {
  sw: worker,
  entry,
  keys,
  homes: src.homes.map(hide),
  heads: { http: src.heads.http.map(hide), fresh: src.heads.fresh.map(hide) },
  wisp: src.wisp,
};
const page = await bundle("loader/page.js", "es2020", pageConf);
// It goes into a CDATA section of the SVG document as it is.
if (page.includes("]]>")) die("the page script contains ]]>, which would end its CDATA section");
// From the build's own document: its title, and its icon, carried in the page
// so the browser does not ask the host for /favicon.ico (on a bucket that is a
// billed request per visitor, for a 403). texts[0] is the SVG document.
const title = /<title>[^<]*<\/title>/.exec(texts[0]!)?.[0] ?? die("the build's document has no title");
const iconTag = /<link\b[^>]*\brel="icon"[^>]*>/.exec(texts[0]!)?.[0] ?? die("the build's document has no icon link");
const iconPath = (/\bhref="(?:\.\/)?([^"]+)"/.exec(iconTag)?.[1] ?? die("the build's icon link has no href")).replace(/&amp;/g, "&");
if (!files[iconPath]) die(`the build's icon ${iconPath} is not in the build`);
const iconType = iconPath.endsWith(".svg") ? "image/svg+xml" : iconPath.endsWith(".png") ? "image/png" : "image/webp";
const icon = `data:${iconType};base64,${readFileSync(join(out, DIR, iconPath)).toString("base64")}`;
// The splash's own colors (index.html, .launch-screen), so the wait before the
// app is not a flash of something else.
const css = `html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#f6f8fc}foreignObject{overflow:visible}img{position:fixed;inset:0;margin:auto;transform:translateY(-30px)}p{position:fixed;left:0;right:0;top:calc(50% + 26px);margin:0;text-align:center;font:500 12px system-ui,sans-serif;color:#5b6577}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}`;
const head = `<meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><link rel="icon" type="${iconType}" href="${icon}" />${title}`;
const body = `<img src="${icon}" alt="" width="64" height="64" /><p></p>`;
writeFileSync(
  join(out, "index.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><foreignObject width="100%" height="100%"><html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head>${head}<style><![CDATA[${css}]]></style></head><body>${body}<script>/*<![CDATA[*/${page}/*]]>*/</script></body></html></foreignObject></svg>\n`,
);
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html lang="en"><head>${head}<style>${css}</style></head><body>${body}<script>${page}</script></body></html>\n`,
);

const size = (name: string) => statSync(join(out, name)).size;
const mb = (list: string[]) => (list.reduce((n, p) => n + files[p]![1], 0) / 1e6).toFixed(1);
console.log(
  `[loader-pack] ${out.replace(`${root}/`, "")}: build ${id}, ${Object.keys(files).length} files, boot set ${boot.length} (${mb(boot)} MB), then ${warm.length} more in the background (${mb(warm)} MB); away ${away.join(", ") || "none"}; worker ${worker} ${size(worker)} B, index.svg ${size("index.svg")} B`,
);
