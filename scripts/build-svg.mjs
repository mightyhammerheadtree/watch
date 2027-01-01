// CDN build: packs the app into svg/index.svg (an XHTML document inside a
// <foreignObject>) next to its assets, so it can be served from a deep path on
// jsDelivr. svg/index.html is the same page for hosts that serve HTML properly
// (S3). Backend hosts come from backends.json, never from flags.
// Run: bun run build:svg -- --profile prod
//      bun run build:svg -- --list
import * as cheerio from "cheerio";
import render from "dom-serializer";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { embedLegacy } from "./loader/legacy-embed.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT = join(ROOT, "svg");

const argv = process.argv.slice(2);
function arg(name) {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return argv[i].includes("=") ? argv[i].split("=").slice(1).join("=") : argv[i + 1];
}
const flag = (name) => argv.some((a) => a === `--${name}` || a.startsWith(`--${name}=`));
function die(message) {
  console.error(`[build-svg] ${message}`);
  process.exit(1);
}

for (const gone of ["api", "wisp"]) {
  if (flag(gone)) die(`--${gone} is not accepted. Put it in backends.json and pick it with --profile.`);
}

// ---- backends.json -------------------------------------------------------

const configPath = resolve(ROOT, arg("config") ?? "backends.json");
if (!existsSync(configPath)) die(`no config at ${relative(ROOT, configPath)}`);
let file;
try {
  file = JSON.parse(readFileSync(configPath, "utf8"));
} catch (error) {
  die(`${relative(ROOT, configPath)} is not valid JSON: ${error.message}`);
}
const profiles = file.backends && typeof file.backends === "object" ? file.backends : {};
const names = Object.keys(profiles);
if (!names.length) die(`${relative(ROOT, configPath)} defines no backends`);

function entriesOf(profile) {
  if (profile.pool !== undefined) {
    if (profile.api !== undefined || profile.wisp !== undefined) return null;
    return Array.isArray(profile.pool) ? profile.pool : null;
  }
  return [{ api: profile.api ?? "", wisp: profile.wisp ?? "" }];
}

if (flag("list")) {
  for (const name of names) {
    const profile = profiles[name];
    console.log(`${name}${name === file.default ? " (default)" : ""}`);
    if (profile.description) console.log(`    ${profile.description}`);
    for (const [i, entry] of (entriesOf(profile) ?? []).entries()) {
      console.log(`    [${i}] api: ${entry.api || "(same origin)"}  wisp: ${entry.wisp || "(same origin)"}`);
    }
  }
  process.exit(0);
}

const profileName = arg("profile") ?? file.default ?? (names.length === 1 ? names[0] : undefined);
if (!profileName) die(`no --profile and no "default". Available: ${names.join(", ")}`);
const profile = profiles[profileName];
if (!profile) die(`no profile "${profileName}". Available: ${names.join(", ")}`);

function checkUrl(label, value, protocols) {
  if (value === "") return;
  let url;
  try {
    url = new URL(value);
  } catch {
    die(`${label} "${value}" is not an absolute url`);
  }
  if (!protocols.includes(url.protocol)) die(`${label} "${value}" must use ${protocols.join(" or ")}`);
  if (/REPLACE-ME|\.example(\.|$)/i.test(url.hostname)) {
    die(`${label} "${value}" is still a placeholder; edit ${relative(ROOT, configPath)}`);
  }
}

const pool = entriesOf(profile);
if (!pool || !pool.length) die(`profile "${profileName}" must use either api/wisp or a non-empty pool, not both`);
for (const [i, entry] of pool.entries()) {
  checkUrl(`pool[${i}].api`, String(entry.api ?? ""), ["https:", "http:"]);
  checkUrl(`pool[${i}].wisp`, String(entry.wisp ?? ""), ["wss:", "ws:"]);
}
const clientConfig = {
  api: pool[0].api ?? "",
  wisp: pool[0].wisp ?? "",
  pool: pool.length > 1 ? pool.map((e) => ({ api: e.api ?? "", wisp: e.wisp ?? "" })) : [],
};
// With the backend on another host, Roblox's host page ships here too (see
// "blox" below) rather than being opened on the backend, so a filter blocking
// the backend as a page cannot stop it. Same-origin builds use the server's.
const bloxBackends = [...new Set(pool.map((e) => String(e.api ?? "")).filter(Boolean).map((api) => new URL(api).origin))];
if (bloxBackends.length) clientConfig.blox = "blox/index.svg";

// A profile with a `loader` block is published as a loader mirror: the build
// goes under b/ and a small page and worker that fetch the current build take
// the root (scripts/loader-pack.ts, README "Publishing"). Checked now, so a
// typo in the block does not cost a whole build first. The app is told the
// worker's name, which is how it knows a loader serves it (src/lib/loader.ts).
const LOADER_PACK = join(ROOT, "scripts/loader-pack.ts");
const loaderArgs = ["--out", OUT, "--profile", profileName, "--config", configPath];
if (profile.loader) {
  const check = spawnSync("bun", [LOADER_PACK, "--check", ...loaderArgs], { cwd: ROOT, stdio: "inherit" });
  if (check.status !== 0) die(`profile "${profileName}": the loader block is not usable (see above)`);
  clientConfig.loader = profile.loader.worker;
}

// ---- build + copy --------------------------------------------------------

if (!flag("skip-build")) {
  const result = spawnSync("node", [join(ROOT, "scripts/build.mjs"), "--relative-paths", "--svg"], { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) die("scripts/build.mjs failed");
}
if (!existsSync(join(DIST, "index.html"))) die("dist/ has no index.html; run without --skip-build");

rmSync(OUT, { recursive: true, force: true });
cpSync(DIST, OUT, { recursive: true });
const manifest = JSON.parse(readFileSync(join(OUT, ".breeze-build.json"), "utf8"));
// The app scripts are obfuscated, so their paths can only be made relative by
// build.mjs itself; neither the rewrite nor the audit below can see into them.
// --svg also makes the app one classic IIFE script: module scripts do not run
// inside the <foreignObject> document.
if (!manifest.relativePaths || !manifest.svg) die("dist/ was built without --relative-paths --svg; run without --skip-build");
rmSync(join(OUT, ".breeze-build.json"), { force: true });

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

// ---- root-absolute paths -> relative ---------------------------------------

// Quoted "/assets/…", "/controller/…", "/scramjet/…" in data and in the
// scripts that ship as plain text. Resolved against the document, which is
// the folder holding index.svg. (JS module imports are written relative to
// the script in source, so they are not touched here.) The obfuscated app
// and head scripts got the same rewrite from build.mjs --relative-paths.
const QUOTED_ABSOLUTE = /(["'`])\/(assets|controller|scramjet)\//g;
const rewriteQuoted = (text) => text.replace(QUOTED_ABSOLUTE, "$1./$2/");

for (const path of walk(OUT)) {
  // assets/legacy/ is vendored too (Scramjet 1.1.0); its own default config
  // carries a "/scramjet/" prefix that breeze always overrides.
  if (/\.(js|json)$/.test(path) && !path.includes(`${join("assets", "vendor")}`) && !path.includes(`${join("assets", "legacy")}`)) {
    const before = readFileSync(path, "utf8");
    const after = rewriteQuoted(before);
    if (after !== before) writeFileSync(path, after);
  }
}
// The worker's importScripts path is handled by the post-build pass
// (scripts/postbuild.mjs): for the svg/portable target it is already written
// bare-relative to a nonce dir, which the worker resolves against its own url.
// The worker file itself was renamed off sw.js there, so there is nothing to
// rewrite by a fixed name here.
//
// A loader mirror runs that worker as a payload of its own worker, long after
// the point where a worker may still import, so for one the imports are
// inlined. In place, not prepended: an imported file that opens with "use
// strict" would otherwise turn the whole worker strict.
if (profile.loader) {
  const workers = readdirSync(OUT).filter((name) => name.endsWith(".js"));
  if (workers.length !== 1) die(`expected the worker to be the one .js file in svg/, found ${workers.join(", ") || "none"}`);
  const swPath = join(OUT, workers[0]);
  const source = readFileSync(swPath, "utf8");
  const calls = [...source.matchAll(/importScripts\(\s*(["'])\.?\/?((?!\/)[^"']+)\1\s*\);?/g)];
  if (calls.length !== (source.match(/importScripts\s*\(/g) ?? []).length) die(`${workers[0]} has an importScripts() this build cannot inline`);
  let inlined = source;
  for (const [call, , rel] of calls) {
    if (!existsSync(join(OUT, rel))) die(`${workers[0]} imports ${rel}, which is not in the build`);
    const body = readFileSync(join(OUT, rel), "utf8");
    inlined = inlined.replace(call, () => `\n${body}\n;\n`);
  }
  writeFileSync(swPath, inlined);
}

// ---- html ----------------------------------------------------------------

// htmlparser2 mode, so the tree can be serialized back out as XML below.
const $ = cheerio.load(readFileSync(join(OUT, "index.html"), "utf8"), { xml: { xmlMode: false, decodeEntities: true } });
for (const [selector, attr] of [["[href]", "href"], ["[src]", "src"], ["[poster]", "poster"]]) {
  $(selector).each((_, el) => {
    const value = $(el).attr(attr);
    if (value && value.startsWith("/") && !value.startsWith("//")) $(el).attr(attr, `.${value}`);
  });
}
// The SVG build parses this page as XML, where an <svg> with no xmlns is an
// unknown XHTML element and draws nothing.
$("svg:not([xmlns])").attr("xmlns", "http://www.w3.org/2000/svg");
const configScript = `window.breezeConfig=${JSON.stringify(clientConfig)};`;
$("head").prepend(`<script>${configScript}</script>`);

const plainHtml = $.html();
writeFileSync(join(OUT, "index.html"), plainHtml);

// ---- svg -----------------------------------------------------------------

// Inside the SVG, document.documentElement is the <svg>, not the <html> that
// holds the page. Point the document helpers at the <html> element, and copy
// data-*/class/style from it onto the <svg> so `:root[data-appearance=…]`
// selectors, which match the real root, still apply.
const SHIM_JS = `(function(){
  var XHTML_NS="http://www.w3.org/1999/xhtml";
  var svg=document.documentElement;
  var root=document.querySelector("foreignObject").firstElementChild;
  var origCE=document.createElement.bind(document);
  var origCENS=document.createElementNS.bind(document);
  Object.defineProperty(document,"head",{get:function(){return root.querySelector("head")},configurable:true});
  Object.defineProperty(document,"body",{get:function(){return root.querySelector("body")},configurable:true});
  Object.defineProperty(document,"documentElement",{get:function(){return root},configurable:true});
  document.createElement=function(t,o){return typeof t==="string"?origCENS(XHTML_NS,t,o):origCE(t,o)};
  document.createElementNS=function(ns,n,o){return (ns==null||ns===XHTML_NS)?origCENS(XHTML_NS,n,o):origCENS(ns,n,o)};
  Object.defineProperty(document,"getElementById",{value:function(id){return root.querySelector('[id="'+String(id).replace(/["\\\\]/g,'\\\\$&')+'"]')},configurable:true,writable:true});
  document.getElementsByTagName=function(t){return root.getElementsByTagNameNS(XHTML_NS,t)};
  document.getElementsByTagNameNS=function(ns,t){return root.getElementsByTagNameNS(ns,t)};
  document.getElementsByClassName=function(c){return root.getElementsByClassName(c)};
  var origQS=document.querySelector.bind(document);
  var origQSA=document.querySelectorAll.bind(document);
  document.querySelector=function(s){try{return root.querySelector(s)||origQS(s)}catch(e){return origQS(s)}};
  document.querySelectorAll=function(s){try{var a=root.querySelectorAll(s);return a.length?a:origQSA(s)}catch(e){return origQSA(s)}};
  var mirrored=/^(data-|class$|style$)/;
  function mirror(){
    var seen={};
    for(var i=0;i<root.attributes.length;i++){var a=root.attributes[i];if(mirrored.test(a.name)){seen[a.name]=1;svg.setAttribute(a.name,a.value)}}
    for(var j=svg.attributes.length-1;j>=0;j--){var n=svg.attributes[j].name;if(mirrored.test(n)&&!seen[n])svg.removeAttribute(n)}
  }
  mirror();
  new MutationObserver(mirror).observe(root,{attributes:true});
})();`;
const RESET_CSS = "html,body{margin:0;width:100%;height:100%;overflow:hidden}foreignObject{overflow:visible}";

// Inline script/style bodies go in as placeholders and come back wrapped in
// CDATA, so the XML parser never sees their < and & characters.
const stash = [];
function toXml(selector) {
  const copy = $(selector).clone();
  copy.find("script:not([src]), style").each((_, el) => {
    const code = $(el).text();
    $(el).text(`__STASH_${stash.push(code) - 1}__`);
  });
  return render(copy.contents().toArray(), { xmlMode: true, decodeEntities: true }).replace(/__STASH_(\d+)__/g, (_m, i) => `<![CDATA[${stash[Number(i)]}]]>`);
}
const headXml = toXml("head");
const bodyXml = toXml("body");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
  <foreignObject width="100%" height="100%">
    <html xmlns="http://www.w3.org/1999/xhtml" lang="en">
      <head>
        <script>/*<![CDATA[*/${SHIM_JS}/*]]>*/</script>
        <style><![CDATA[${RESET_CSS}]]></style>
${headXml}
      </head>
      <body>
${bodyXml}
      </body>
    </html>
  </foreignObject>
</svg>
`;
writeFileSync(join(OUT, "index.svg"), svg);

// ---- blox ----------------------------------------------------------------

// webblox/ as server/blox.ts serves it, plus index.svg, the way in on a host
// that serves neither .html as a page nor isolation headers: it registers
// sw.js?standalone, which then serves the page and fetches the engine (too big
// for a CDN) from whichever of these backends the app is using.
if (bloxBackends.length) {
  const BLOX_SRC = join(ROOT, "webblox");
  const BLOX_OUT = join(OUT, "blox");
  mkdirSync(BLOX_OUT, { recursive: true });
  for (const name of ["index.html", "index.svg", "host.js", "host.css"]) cpSync(join(BLOX_SRC, name), join(BLOX_OUT, name));
  cpSync(join(ROOT, "assets", "vendor", "epoxy-transport.mjs"), join(BLOX_OUT, "epoxy.mjs"));
  const sw = readFileSync(join(BLOX_SRC, "sw.js"), "utf8");
  const BACKENDS_SLOT = "/* breeze:backends */ [];";
  if (!sw.includes(BACKENDS_SLOT)) die("webblox/sw.js has no backends slot");
  writeFileSync(join(BLOX_OUT, "sw.js"), sw.replace(BACKENDS_SLOT, `${JSON.stringify(bloxBackends)};`));
}

// ---- audit ---------------------------------------------------------------

// A path starting with "/" resolves against the CDN's root and 404s. Anything
// left over here fails the build rather than shipping.
const problems = [];
const ABSOLUTE_ATTR = /\s(?:href|src|poster|srcset)="\/(?!\/)/;
const ABSOLUTE_QUOTED = /(["'`])\/(?:assets|controller|scramjet)\//;
for (const path of ["index.html", "index.svg"]) {
  const text = readFileSync(join(OUT, path), "utf8");
  if (ABSOLUTE_ATTR.test(text)) problems.push(`${path}: root-absolute href/src`);
  // Accents work by editing this link (assets/js/b.appearance.js).
  if (!/\bid=["']colorlink["']/.test(text)) problems.push(`${path}: no id="colorlink" link, accents would do nothing`);
}
for (const path of walk(OUT)) {
  const rel = relative(OUT, path);
  if (rel.startsWith(join("assets", "vendor")) || rel.startsWith(join("assets", "legacy"))) {
    // Vendored bundles are left alone, but a root-absolute module import in
    // one resolves against the CDN's root and 404s (sapphire.mjs once did).
    if (/\.mjs$/.test(path) && /(?:\bfrom|\bimport)\s*["']\/(?!\/)/.test(readFileSync(path, "utf8"))) {
      problems.push(`${rel}: root-absolute module import`);
    }
    continue;
  }
  if (/\.(js|json)$/.test(path) && ABSOLUTE_QUOTED.test(readFileSync(path, "utf8"))) {
    problems.push(`${rel}: root-absolute asset path`);
  }
  if (/\.css$/.test(path) && /url\(\s*["']?\/(?!\/)/.test(readFileSync(path, "utf8"))) {
    problems.push(`${rel}: root-absolute url()`);
  }
}
if (problems.length) die(`absolute paths would break on a CDN:\n  ${problems.join("\n  ")}`);

writeFileSync(join(OUT, "robots.txt"), "User-agent: *\nDisallow: /\n");
const count = walk(OUT).length;
const mb = (walk(OUT).reduce((n, f) => n + statSync(f).size, 0) / 1048576).toFixed(1);
console.log(`[build-svg] profile "${profileName}": ${count} files, ${mb} MB -> svg/ (index.svg, index.html)`);

// Last, on a build that has passed everything above: it moves the tree.
if (profile.loader) {
  // The Scramjet 1.1.0 engine's worker cannot be registered from a copy
  // either, so it rides in the build's worker (scripts/loader/legacy-embed.mjs)
  // and boot.mjs uses the loader's worker instead of registering its own. Only
  // after the audit above: sj.all.js is vendored, and its default config
  // carries a "/scramjet/" prefix breeze always overrides.
  const swName = readdirSync(OUT).find((name) => name.endsWith(".js"));
  const legacy = (name) => readFileSync(join(OUT, "assets", "legacy", name), "utf8");
  try {
    writeFileSync(join(OUT, swName), embedLegacy(readFileSync(join(OUT, swName), "utf8"), legacy("sw.js"), legacy("sj.all.js")));
  } catch (err) {
    die(`${swName}: ${err.message ?? err}`);
  }
  const pack = spawnSync("bun", [LOADER_PACK, ...loaderArgs], { cwd: ROOT, stdio: "inherit" });
  if (pack.status !== 0) die("scripts/loader-pack.ts failed");
}
