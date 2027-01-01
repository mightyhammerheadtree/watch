// S3 build, after build-svg: splits the heavy static files across the jsDelivr
// mirror repos named by the profile's "mirrors" in backends.json, and swaps the
// app's stylesheet and entry script in index.html for a loader that uses a
// mirror when it answers and the bucket's own copy when it does not.
// Run: node scripts/cdn-offload.mjs --version <tag> [--profile s3] [--dir svg] [--stage cdn-stage]
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export const HOSTS = ["cdn.jsdelivr.net", "fastly.jsdelivr.net", "gcore.jsdelivr.net"];
export const APP_PREFIXES = ["assets/app/"];
export const MEDIA_PREFIXES = ["assets/img/", "assets/extensions/"];
// jsDelivr refuses a GitHub package over 50 MB (403 for every file) and a file over 20 MB.
export const MIRROR_LIMIT = 45 * 1024 * 1024;
export const FILE_LIMIT = 20 * 1024 * 1024;

const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export function parseMirrors(value) {
  const list = Array.isArray(value) ? value : [];
  for (const entry of list) {
    if (typeof entry !== "string" || !REPOSITORY.test(entry)) throw new Error(`mirror "${entry}" is not <owner>/<repo>`);
  }
  if (new Set(list).size !== list.length) throw new Error("mirrors are listed twice");
  return list;
}

export function probeName(version) {
  return `${createHash("sha256").update(version).digest("hex").slice(0, 16)}.txt`;
}

// JSON manifests stay in the bucket: extensions.ts checks each zip against the
// sha256 in bundled.json, so that file must not come from a public mirror.
export function mirrorFor(path, count) {
  if (APP_PREFIXES.some((prefix) => path.startsWith(prefix))) return 0;
  if (MEDIA_PREFIXES.some((prefix) => path.startsWith(prefix)) && !path.endsWith(".json")) return fnv1a(path) % count;
  return -1;
}

export function planMirrors(files, mirrors) {
  const plan = mirrors.map((repository) => ({ repository, files: [], bytes: 0 }));
  for (const { path, size } of files) {
    const index = mirrorFor(path, mirrors.length);
    if (index < 0) continue;
    if (size > FILE_LIMIT) throw new Error(`${path} is over jsDelivr's 20 MB file limit`);
    plan[index].files.push(path);
    plan[index].bytes += size;
  }
  for (const mirror of plan) {
    if (mirror.bytes > MIRROR_LIMIT) {
      const mb = (mirror.bytes / 1048576).toFixed(1);
      throw new Error(`${mirror.repository} would hold ${mb} MB, over the ${MIRROR_LIMIT / 1048576} MB budget; add another mirror to backends.json`);
    }
  }
  return plan;
}

function sri(bytes) {
  return `sha384-${createHash("sha384").update(bytes).digest("base64")}`;
}

function loader(config) {
  return `<script>
(() => {
  const [mirrors, hosts, version, probe, timeoutMs, appPrefixes, mediaPrefixes, styles, entry] = ${JSON.stringify(config)};
  const fnv1a = ${fnv1a.toString()};
  const local = new URL("./", document.baseURI).href;
  const flag = "breeze-cdn-off:" + version;
  const off = () => { try { return sessionStorage.getItem(flag) === "1"; } catch { return false; } };
  const disable = () => { try { sessionStorage.setItem(flag, "1"); } catch {} };
  const check = (base) => new Promise((resolve) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    fetch(base + probe, { cache: "no-store", mode: "cors", signal: controller.signal })
      .then(async (response) => response.ok && (await response.text()).trim() === "OK")
      .catch(() => false)
      .then((ok) => { clearTimeout(timer); resolve(ok); });
  });
  const pick = (repository) => new Promise((resolve) => {
    let pending = hosts.length;
    let done = false;
    for (const host of hosts) {
      const base = "https://" + host + "/gh/" + repository + "@" + version + "/";
      check(base).then((ok) => {
        if (done) return;
        if (ok) { done = true; resolve(base); }
        else if (--pending === 0) resolve(null);
      });
    }
  });
  const mirrorFor = (path) => {
    if (appPrefixes.some((prefix) => path.startsWith(prefix))) return 0;
    if (mediaPrefixes.some((prefix) => path.startsWith(prefix)) && !path.endsWith(".json")) return fnv1a(path) % mirrors.length;
    return -1;
  };
  const add = (tag, attrs) => {
    const el = document.createElement(tag);
    Object.assign(el, attrs);
    return el;
  };
  const style = (file, integrity, base) => new Promise((resolve) => {
    const link = add("link", { rel: "stylesheet", crossOrigin: "anonymous", integrity, href: base + file });
    link.onload = resolve;
    link.onerror = () => {
      if (base === local) return resolve();
      link.remove();
      style(file, integrity, local).then(resolve);
    };
    document.head.append(link);
  });
  const script = (file, integrity, base) => {
    const el = add("script", { crossOrigin: "anonymous", integrity, src: base + file });
    if (base !== local) el.onerror = () => { disable(); el.remove(); script(file, integrity, local); };
    document.body.append(el);
  };
  (async () => {
    const bases = off() ? mirrors.map(() => null) : await Promise.all(mirrors.map(pick));
    const config = window.breezeConfig || (window.breezeConfig = {});
    config.cdn = (path) => {
      const clean = String(path).replace(/^\\.\\//, "");
      const index = mirrorFor(clean);
      const base = index < 0 ? null : bases[index];
      return base ? new URL(clean, base).href : null;
    };
    document.addEventListener("error", (event) => {
      const el = event.target;
      if (!el || el.tagName !== "IMG") return;
      const src = el.currentSrc || el.src || "";
      const base = bases.find((b) => b && src.startsWith(b));
      if (base) el.src = local + src.slice(base.length);
    }, true);
    const app = bases[0] || local;
    await Promise.all(styles.map(([file, integrity]) => style(file, integrity, app)));
    script(entry[0], entry[1], app);
  })();
})();
</script>`;
}

const ASSET_TAG = /[ \t]*<(link|script)\b[^>]*?(?:href|src)="(?:\.\/)?(assets\/app\/[^"]+)"[^>]*>(?:<\/script>)?\n?/g;

export function rewriteHtml(html, { mirrors, version, readFile, timeoutMs = 1800 }) {
  const styles = [];
  const entries = [];
  const stripped = html.replace(ASSET_TAG, (tag, kind, file) => {
    if (kind === "script") entries.push(file);
    else if (/\brel="stylesheet"/.test(tag)) styles.push(file);
    else return tag;
    return "";
  });
  if (entries.length !== 1) throw new Error(`expected one app entry script in index.html, found ${entries.length}`);
  if (!stripped.includes("</body>")) throw new Error("index.html has no </body>");
  const config = [
    mirrors,
    HOSTS,
    version,
    probeName(version),
    timeoutMs,
    APP_PREFIXES,
    MEDIA_PREFIXES,
    styles.map((file) => [file, sri(readFile(file))]),
    [entries[0], sri(readFile(entries[0]))],
  ];
  return stripped.replace("</body>", `${loader(config)}\n</body>`);
}

function walk(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path, root);
    return [{ path: relative(root, path).split(sep).join("/"), size: statSync(path).size }];
  });
}

export function applyOffload({ dir, stage, mirrors, version }) {
  if (!VERSION.test(version)) throw new Error(`version "${version}" is not a valid tag`);
  const plan = planMirrors(walk(dir), mirrors);
  const indexPath = join(dir, "index.html");
  const html = rewriteHtml(readFileSync(indexPath, "utf8"), { mirrors, version, readFile: (file) => readFileSync(join(dir, file)) });
  rmSync(stage, { recursive: true, force: true });
  const probe = probeName(version);
  const summary = plan.map((mirror, index) => {
    const out = join(stage, String(index));
    for (const file of mirror.files) {
      mkdirSync(dirname(join(out, file)), { recursive: true });
      cpSync(join(dir, file), join(out, file));
    }
    writeFileSync(join(out, probe), "OK\n");
    return { repository: mirror.repository, dir: out, files: mirror.files.length, bytes: mirror.bytes };
  });
  writeFileSync(join(stage, "plan.json"), `${JSON.stringify({ version, probe, mirrors: summary }, null, 2)}\n`);
  writeFileSync(indexPath, html);
  return summary;
}

function arg(argv, name) {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return argv[i].includes("=") ? argv[i].split("=").slice(1).join("=") : argv[i + 1];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const dir = resolve(ROOT, arg(argv, "dir") ?? "svg");
  const stage = resolve(ROOT, arg(argv, "stage") ?? "cdn-stage");
  const profileName = arg(argv, "profile") ?? "s3";
  const version = String(arg(argv, "version") ?? process.env.CDN_VERSION ?? "").trim();
  try {
    if (!existsSync(join(dir, "index.html"))) throw new Error(`${relative(ROOT, dir)}/ has no index.html; run build:svg first`);
    const file = JSON.parse(readFileSync(join(ROOT, "backends.json"), "utf8"));
    const profile = file.backends?.[profileName];
    if (!profile) throw new Error(`no profile "${profileName}" in backends.json`);
    const mirrors = parseMirrors(profile.mirrors);
    if (!mirrors.length || !version) {
      rmSync(stage, { recursive: true, force: true });
      console.log(`[cdn-offload] ${mirrors.length ? "no --version" : `no mirrors in "${profileName}"`}; the bucket serves everything`);
    } else {
      for (const mirror of applyOffload({ dir, stage, mirrors, version })) {
        console.log(`[cdn-offload] ${mirror.repository}@${version}: ${mirror.files} files, ${(mirror.bytes / 1048576).toFixed(1)} MB`);
      }
    }
  } catch (error) {
    console.error(`[cdn-offload] ${error.message}`);
    process.exit(1);
  }
}
