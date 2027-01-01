import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { MIRROR_LIMIT, applyOffload, fnv1a, mirrorFor, parseMirrors, planMirrors, probeName, rewriteHtml } from "./cdn-offload.mjs";

const HTML = `<!doctype html>
<html><head>
    <link rel="icon" type="image/webp" href="./assets/app/fav-x.webp">
    <link rel="stylesheet" href="./assets/css/colors/default.css" id="colorlink">
    <link rel="stylesheet" crossorigin href="./assets/app/style-abc.css">
  </head>
  <body>
    <div id="root"></div>
    <script src="./t4ybc/b4y1zj.js"></script>
  <script src="./assets/app/index-abc.js"></script>
</body>
</html>
`;

function write(dir, rel, body) {
  mkdirSync(join(dir, rel, ".."), { recursive: true });
  writeFileSync(join(dir, rel), body);
}

test("fnv1a matches the 32-bit FNV-1a reference values", () => {
  assert.equal(fnv1a(""), 0x811c9dc5);
  assert.equal(fnv1a("a"), 0xe40c292c);
  assert.equal(fnv1a("foobar"), 0xbf9cf968);
});

test("the app bundle pins to the first mirror, media spreads, everything else stays in the bucket", () => {
  assert.equal(mirrorFor("assets/app/index-abc.js", 3), 0);
  assert.equal(mirrorFor("assets/img/games/x.png", 3), fnv1a("assets/img/games/x.png") % 3);
  assert.equal(mirrorFor("assets/extensions/bundled.json", 3), -1);
  assert.equal(mirrorFor("assets/vendor/epoxy-transport.mjs", 3), -1);
  assert.equal(mirrorFor("assets/icons/discord/sprite.svg", 3), -1);
  assert.equal(mirrorFor("index.html", 3), -1);
});

test("planMirrors refuses a mirror jsDelivr would reject", () => {
  const files = [{ path: "assets/img/a.png", size: MIRROR_LIMIT + 1 }];
  assert.throws(() => planMirrors(files, ["o/a"]), /20 MB file limit/);
  const many = Array.from({ length: 12 }, (_, i) => ({ path: `assets/img/${i}.png`, size: 5 * 1024 * 1024 }));
  assert.throws(() => planMirrors(many, ["o/a"]), /add another mirror/);
  const plan = planMirrors(many, ["o/a", "o/b", "o/c"]);
  assert.equal(plan.reduce((n, m) => n + m.files.length, 0), 12);
});

test("parseMirrors only takes owner/repo names", () => {
  assert.deepEqual(parseMirrors(["o/a", "o/b"]), ["o/a", "o/b"]);
  assert.deepEqual(parseMirrors(undefined), []);
  assert.throws(() => parseMirrors(["https://github.com/o/a"]), /owner/);
  assert.throws(() => parseMirrors(["o/a", "o/a"]), /twice/);
});

test("rewriteHtml swaps the app stylesheet and entry for the loader with SRI", () => {
  const files = { "assets/app/style-abc.css": "body{}", "assets/app/index-abc.js": "0;" };
  const html = rewriteHtml(HTML, { mirrors: ["o/a"], version: "v1", readFile: (f) => Buffer.from(files[f]) });
  assert.ok(html.includes('href="./assets/app/fav-x.webp"'));
  assert.ok(html.includes('id="colorlink"'));
  assert.ok(html.includes('<script src="./t4ybc/b4y1zj.js"></script>'));
  assert.ok(!html.includes('src="./assets/app/index-abc.js"'));
  assert.ok(!html.includes('href="./assets/app/style-abc.css"'));
  const sri = `sha384-${createHash("sha384").update("0;").digest("base64")}`;
  assert.ok(html.includes(sri));
  assert.ok(html.includes(probeName("v1")));
  assert.throws(() => rewriteHtml("<body></body>", { mirrors: ["o/a"], version: "v1", readFile: () => Buffer.from("") }), /one app entry/);
});

function runLoader(html, { live, sessionOff = false }) {
  const script = html.match(/<script>\n(\(\(\) => \{[\s\S]*?)<\/script>/)[1];
  const appended = [];
  const fetched = [];
  const listeners = [];
  const element = (tag) => ({ tag, remove() {} });
  const context = {
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Promise,
    String,
    Math,
    window: { breezeConfig: { api: "" } },
    sessionStorage: { getItem: () => (sessionOff ? "1" : null), setItem() {} },
    document: {
      baseURI: "https://s3.amazonaws.com/penpad/index.html",
      addEventListener: (type, listener, capture) => listeners.push({ type, listener, capture }),
      createElement: element,
      head: { append: (el) => { appended.push(el); queueMicrotask(() => el.onload?.()); } },
      body: { append: (el) => appended.push(el) },
    },
    fetch: async (url) => {
      fetched.push(String(url));
      const ok = live.some((prefix) => String(url).startsWith(prefix));
      return { ok, text: async () => (ok ? "OK\n" : "") };
    },
  };
  context.window.document = context.document;
  runInNewContext(script, context);
  return { context, appended, fetched, listeners };
}

test("the loader takes a live mirror and falls back to the bucket per mirror", async () => {
  const files = { "assets/app/style-abc.css": "body{}", "assets/app/index-abc.js": "0;" };
  const html = rewriteHtml(HTML, { mirrors: ["o/a", "o/b"], version: "v1", readFile: (f) => Buffer.from(files[f]), timeoutMs: 200 });
  const { context, appended, listeners } = runLoader(html, { live: ["https://fastly.jsdelivr.net/gh/o/a@v1/"] });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const entry = appended.find((el) => el.tag === "script");
  assert.equal(entry.src, "https://fastly.jsdelivr.net/gh/o/a@v1/assets/app/index-abc.js");
  assert.ok(entry.integrity.startsWith("sha384-"));
  assert.equal(appended.find((el) => el.tag === "link").href, "https://fastly.jsdelivr.net/gh/o/a@v1/assets/app/style-abc.css");
  const cdn = context.window.breezeConfig.cdn;
  const onA = ["x", "y", "z", "w"].map((n) => `assets/img/games/${n}.png`).find((p) => fnv1a(p) % 2 === 0);
  const onB = ["x", "y", "z", "w"].map((n) => `assets/img/games/${n}.png`).find((p) => fnv1a(p) % 2 === 1);
  assert.equal(cdn(onA), `https://fastly.jsdelivr.net/gh/o/a@v1/${onA}`);
  assert.equal(cdn(`./${onA}`), `https://fastly.jsdelivr.net/gh/o/a@v1/${onA}`);
  assert.equal(cdn(onB), null);
  assert.equal(cdn("assets/vendor/sapphire.mjs"), null);
  const onError = listeners.find((l) => l.type === "error" && l.capture).listener;
  const image = { tagName: "IMG", src: cdn(onA) };
  onError({ target: image });
  assert.equal(image.src, `https://s3.amazonaws.com/penpad/${onA}`);
  const other = { tagName: "IMG", src: "https://elsewhere.test/x.png" };
  onError({ target: other });
  assert.equal(other.src, "https://elsewhere.test/x.png");
});

test("the loader uses the bucket when every mirror is down or the session gave up on them", async () => {
  const files = { "assets/app/style-abc.css": "body{}", "assets/app/index-abc.js": "0;" };
  const html = rewriteHtml(HTML, { mirrors: ["o/a"], version: "v1", readFile: (f) => Buffer.from(files[f]), timeoutMs: 200 });
  for (const options of [{ live: [] }, { live: ["https://cdn.jsdelivr.net/"], sessionOff: true }]) {
    const { appended, fetched } = runLoader(html, options);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(appended.find((el) => el.tag === "script").src, "https://s3.amazonaws.com/penpad/assets/app/index-abc.js");
    if (options.sessionOff) assert.equal(fetched.length, 0);
  }
});

test("applyOffload stages each mirror with its probe and rewrites index.html", () => {
  const root = mkdtempSync(join(tmpdir(), "breeze-cdn-"));
  try {
    const dir = join(root, "svg");
    write(dir, "index.html", HTML);
    write(dir, "assets/app/style-abc.css", "body{}");
    write(dir, "assets/app/index-abc.js", "0;");
    write(dir, "assets/img/games/a.png", "a");
    write(dir, "assets/extensions/bundled.json", "{}");
    write(dir, "assets/vendor/x.mjs", "0;");
    const stage = join(root, "stage");
    const summary = applyOffload({ dir, stage, mirrors: ["o/a", "o/b"], version: "v1" });
    assert.equal(summary.length, 2);
    const plan = JSON.parse(readFileSync(join(stage, "plan.json"), "utf8"));
    assert.equal(plan.probe, probeName("v1"));
    assert.ok(existsSync(join(stage, "0", "assets/app/index-abc.js")));
    assert.ok(existsSync(join(stage, String(fnv1a("assets/img/games/a.png") % 2), "assets/img/games/a.png")));
    for (const index of ["0", "1"]) {
      assert.equal(readFileSync(join(stage, index, plan.probe), "utf8"), "OK\n");
      assert.ok(!existsSync(join(stage, index, "assets/vendor/x.mjs")));
      assert.ok(!existsSync(join(stage, index, "assets/extensions/bundled.json")));
    }
    const rewritten = readFileSync(join(dir, "index.html"), "utf8");
    assert.ok(rewritten.includes('"o/a","o/b"'));
    assert.ok(!rewritten.includes('src="./assets/app/index-abc.js"'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
