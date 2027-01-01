# Build and DOM Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a validated, per-build-obfuscated production artifact and mount Breeze's UI in a closed shadow root without changing proxied-page identity.

**Architecture:** A random runtime manifest drives path, global, ID, and class rotation while a staged build copies only deployable files, scrubs proxy signatures, obfuscates Breeze-owned code, audits references, and atomically publishes `dist/`. A private ES-module root layer owns a closed `ShadowRoot`; migrated UI modules use its operations while document metadata and browser APIs remain document-scoped.

**Tech Stack:** Bun 1.3+, Node.js 20+, ES modules, `javascript-obfuscator` 4.1.1, Node test runner, Bun test runner, vanilla HTML/CSS/JavaScript.

**Spec:** `docs/superpowers/specs/2026-09-19-build-dom-hardening-design.md`

## Global Constraints

- Layer 1 only: do not add user-agent/navigator spoofing, canvas noise, or WebRTC manipulation.
- Keep Scramjet, controller, service-worker, transport, vendor, and cross-realm code unobfuscated.
- Keep every WASM string replacement exactly the same byte length as its source string.
- Development serves readable source; production serves only a successful `dist/` build.
- Never copy SQLite files, source maps, tests, server source, logs, repository metadata, or package-manager files into `dist/`.
- Preserve API, WebSocket, health, SPA fallback, CSP, conditional-request, cloud catalog, game, browser, and fullscreen behavior.
- Do not expose the closed `ShadowRoot` through `window`, the host, or a public Breeze API.
- Build into a sibling staging directory and preserve the last valid `dist/` when any step fails.

## Review Focus

- A returning client controlled by the previous worker must unregister it and register the newly rotated worker before proxy startup; Task 6 adds this test.
- Identifier replacement must be context-aware rather than corrupting longer names or visible prose; Task 2 adds CSS, HTML, and JavaScript boundary tests.
- A failed build with an existing `dist/` must leave every existing byte untouched; Task 3 adds a sentinel preservation test.
- Shadow-DOM event retargeting must not break dropdown dismissal, keyboard shortcuts, overlay state, or dynamic theme links; Task 5 adds root-scoped behavior tests and smoke checks.
- Production static serving must allow generated paths while still rejecting traversal, dotfiles, source files, and build metadata; Task 7 adds request-level tests.

---

### Task 1: Runtime Manifest Model

**Files:**
- Create: `build/runtime-manifest.mjs`
- Create: `build/runtime-manifest.test.mjs`
- Create: `build/test-fixtures.mjs`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Consumes: Node `crypto.randomBytes`; the current Scramjet/controller filenames.
- Produces: `generateManifest(randomBytesFn?)`, `validateManifest(manifest)`, `sameLengthToken(literal, seed)`, `GLOBAL_NAMES`, `DOM_IDS`, `ROTATE_CLASSES`, `FINGERPRINT_LITERALS`, `VENDOR_FILES`, and test-only `fixtureManifest(overrides?)`.

- [ ] **Step 1: Install the pinned obfuscator dependency**

Run:

```bash
npm install --save-dev javascript-obfuscator@4.1.1
```

Expected: `package.json` and `package-lock.json` record exactly version `4.1.1`.

- [ ] **Step 2: Write manifest tests**

Create tests that pin the public shape, uniqueness, fixed-length replacements,
and deterministic injection point:

```js
import test from "node:test";
import assert from "node:assert/strict";
import {
  DOM_IDS, FINGERPRINT_LITERALS, GLOBAL_NAMES, ROTATE_CLASSES,
  generateManifest, sameLengthToken, validateManifest,
} from "./runtime-manifest.mjs";

test("generateManifest returns unique deploy-time names", () => {
  const manifest = generateManifest();
  validateManifest(manifest);
  const generated = [
    manifest.scramjetDir, manifest.controllerDir, manifest.workerFile,
    manifest.proxyPrefix, ...Object.values(manifest.files),
    ...Object.values(manifest.globals), ...Object.values(manifest.ids),
    ...Object.values(manifest.classes),
  ];
  assert.equal(new Set(generated).size, generated.length);
});

test("fingerprint replacements preserve byte length", () => {
  const manifest = generateManifest();
  for (const literal of FINGERPRINT_LITERALS) {
    assert.equal(Buffer.byteLength(manifest.fingerprints[literal]), Buffer.byteLength(literal));
  }
  assert.equal(sameLengthToken("scramjet-attr-", "_seed").length, 14);
});

test("manifest covers every configured identifier", () => {
  const manifest = generateManifest();
  assert.deepEqual(Object.keys(manifest.globals), GLOBAL_NAMES);
  assert.deepEqual(Object.keys(manifest.ids), DOM_IDS);
  assert.deepEqual(Object.keys(manifest.classes), ROTATE_CLASSES);
});
```

Create `fixtureManifest` with a fresh counter-scoped byte generator so every
call is repeatable without nonce collisions:

```js
import { generateManifest } from "./runtime-manifest.mjs";

export function fixtureManifest(overrides = {}) {
  let call = 0;
  const deterministicBytes = (size) => Buffer.alloc(size, ++call);
  const manifest = generateManifest(deterministicBytes);
  return {
    ...manifest,
    ...overrides,
    globals: { ...manifest.globals, ...overrides.globals },
    ids: { ...manifest.ids, ...overrides.ids },
    classes: { ...manifest.classes, ...overrides.classes },
    files: { ...manifest.files, ...overrides.files },
  };
}
```

- [ ] **Step 3: Run the tests and verify the expected failure**

Run: `node --test build/runtime-manifest.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `runtime-manifest.mjs`.

- [ ] **Step 4: Implement the manifest generator**

Use Cherri's mechanism but define Breeze's exact rotation surface:

```js
import { randomBytes } from "node:crypto";

export const GLOBAL_NAMES = ["$scramjet", "$scramjetController"];
export const DOM_IDS = [
  "breeze-host", "breeze-app", "home-view", "browser", "games",
  "settings", "colorlink",
];
export const ROTATE_CLASSES = ["homecontent", "games-panel", "settings-panel", "search-shell", "grid"];
export const VENDOR_FILES = {
  scramjet: ["scramjet.js", "scramjet.wasm"],
  controller: ["controller.api.js", "controller.inject.js", "controller.sw.js"],
};
export const FINGERPRINT_LITERALS = [
  "$scramjet$wrappostmessage", "$scramjet$pushsourcemap", "$scramjet$messagetype",
  "$scramjet$setrealmfn", "$scramjet$tempunused", "$scramjet$temploc",
  "$scramjet$rewrite", "$scramjet$import", "$scramjet$origin",
  "$scramjet$tryset", "$scramjet$clean", "$scramjet$prop", "$scramjet$meta",
  "$scramjet$wrap", "$scramjet$data", "$scramjet__",
  "__scramjet_controller_channel", "__scramjet_controller", "scramjet-attr-",
  "scramjet-attr", "scramjet-injected", "SCRAMJETCLIENTNAME", "SCRAMJETCLIENT",
  "ScramjetFetchTrackedClient", "ScramjetFetchHandler", "ScramjetClient",
  "ScramjetHeaders", "ScramjetFrame", "@mercuryworkshop/scramjet",
  "SCRAMJET", "scramjet",
];
```

Generate collision-checked lowercase alphanumeric names, a 16-character hex
salt, fixed-length fingerprints, `proxyPrefix` with leading and trailing `/`,
and extension-preserving file names. `validateManifest` rejects missing,
duplicate, non-relative, or length-changing values.

- [ ] **Step 5: Run the manifest tests**

Run: `node --test build/runtime-manifest.test.mjs`

Expected: all tests PASS.

- [ ] **Step 6: Commit the manifest model**

```bash
git add package.json package-lock.json build/runtime-manifest.mjs build/runtime-manifest.test.mjs build/test-fixtures.mjs
git commit -m "Add randomized runtime manifest"
```

---

### Task 2: Safe Build Transform Library

**Files:**
- Create: `build/transforms.mjs`
- Create: `build/transforms.test.mjs`

**Interfaces:**
- Consumes: a validated manifest from Task 1 and UTF-8 text or `Buffer` inputs.
- Produces: `assertInside(root, path)`, `replaceTokenMap(source, map)`, `replaceWasmLiterals(buffer, map)`, `rewriteRuntimeText(source, manifest, kind)`, `collectRelativeReferences(source, kind)`, and `auditArtifact(root, manifest)`.

- [ ] **Step 1: Write failing transform tests**

Cover complete-token replacement, longer-name preservation, byte-safe WASM
rewriting, traversal rejection, and coordinated path rewriting:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fixtureManifest } from "./test-fixtures.mjs";
import {
  assertInside, auditArtifact, replaceWasmLiterals, rewriteRuntimeText,
} from "./transforms.mjs";

async function makeAuditFixture({ index, app, manifest }) {
  const root = await mkdtemp(join(tmpdir(), "breeze-audit-"));
  await mkdir(join(root, "assets"), { recursive: true });
  await writeFile(join(root, "index.html"), index);
  await writeFile(join(root, "assets/app.js"), app);
  await writeFile(join(root, manifest.workerFile), "self.addEventListener('fetch',()=>{})");
  await writeFile(join(root, ".breeze-build.json"), JSON.stringify({
    version: 1, workerFile: manifest.workerFile, buildSalt: manifest.salt,
  }));
  return root;
}

test("class replacement is contextual and respects boundaries", () => {
  const manifest = fixtureManifest({ classes: { "games-panel": "_rotated" } });
  assert.equal(
    rewriteRuntimeText('.games-panel{}.games-panel-wide{content:"games-panel"}', manifest, "css"),
    '._rotated{}.games-panel-wide{content:"games-panel"}',
  );
  assert.equal(
    rewriteRuntimeText('<div class="games-panel games-panel-wide">games-panel</div>', manifest, "html"),
    '<div class="_rotated games-panel-wide">games-panel</div>',
  );
});

test("WASM replacement preserves offsets and total length", () => {
  const source = Buffer.from("left:scramjet:right");
  const output = replaceWasmLiterals(source, { scramjet: "_8chars" });
  assert.equal(output.buffer.length, source.length);
  assert.equal(output.buffer.toString(), "left:_8chars:right");
});

test("assertInside rejects sibling and traversal targets", () => {
  assert.throws(() => assertInside("/tmp/build", "/tmp/escape"), /outside staging root/);
  assert.equal(assertInside("/tmp/build", "/tmp/build/assets/app.js"), "/tmp/build/assets/app.js");
});

test("runtime rewrite updates worker and proxy configuration together", () => {
  const manifest = fixtureManifest();
  const input = 'register("/sw.js"); const p="/~/sj/"; importScripts("/controller/controller.sw.js")';
  const output = rewriteRuntimeText(input, manifest, "js");
  assert.match(output, new RegExp(manifest.workerFile));
  assert.doesNotMatch(output, /controller\/controller\.sw\.js/);
});

test("artifact audit rejects dangling references and original signatures", async () => {
  const manifest = fixtureManifest();
  const root = await makeAuditFixture({
    index: '<script src="/missing.js"></script>',
    app: 'globalThis.$scramjet',
    manifest,
  });
  await assert.rejects(() => auditArtifact(root, manifest), /missing\.js|\$scramjet/);
});
```

The fixture manifest is a complete literal object in the test with stable
values such as `_sj001`, `_ctl01`, `_worker.js`, and `/_proxy/`.

- [ ] **Step 2: Verify the transform tests fail**

Run: `node --test build/transforms.test.mjs`

Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `transforms.mjs`.

- [ ] **Step 3: Implement path and token primitives**

Implement `assertInside` with `resolve()` plus a root-and-separator boundary.
Implement longest-key-first replacement using escaped regular expressions and
the JavaScript identifier boundaries `(?<![A-Za-z0-9_$])` and
`(?![A-Za-z0-9_$])`; this prevents the standalone `$scramjet` global from
matching the prefix of `$scramjet$wrap`. Use exact
`split().join()` replacement for proxy fingerprints because punctuation is part
of the runtime string.

- [ ] **Step 4: Implement fixed-length binary rewriting**

Copy the input buffer before mutation, reject any replacement with a different
UTF-8 byte length, replace every occurrence, and return `{ buffer, hits }` so
the artifact audit can report whether configured literals were encountered.

- [ ] **Step 5: Implement runtime rewriting and reference collection**

`rewriteRuntimeText` applies, in order: globals, fingerprints, runtime paths,
IDs, and classes. ID/class rewriting is syntax-aware: HTML `id`/`class`
attributes, CSS ID/class selectors, and JavaScript selector/classList literals
change, while text nodes, CSS `content`, log strings, and longer tokens do not.
The runtime path map is:

```js
const paths = {
  "/sw.js": `/${manifest.workerFile}`,
  "/scramjet/scramjet.js": `/${manifest.scramjetDir}/${manifest.files["scramjet.js"]}`,
  "/scramjet/scramjet.wasm": `/${manifest.scramjetDir}/${manifest.files["scramjet.wasm"]}`,
  "/controller/controller.api.js": `/${manifest.controllerDir}/${manifest.files["controller.api.js"]}`,
  "/controller/controller.inject.js": `/${manifest.controllerDir}/${manifest.files["controller.inject.js"]}`,
  "/controller/controller.sw.js": `/${manifest.controllerDir}/${manifest.files["controller.sw.js"]}`,
  "/~/sj/": manifest.proxyPrefix,
};
```

`collectRelativeReferences` extracts root-relative `src`, `href`, dynamic
`import()`, static `from`, `url()`, `register()`, and `importScripts()` values,
while ignoring `/api/`, `/socket/`, `data:`, `blob:`, and external URLs.

`auditArtifact` recursively rejects maps, configured original paths/globals/
fingerprints, references whose decoded path does not exist below the artifact
root, a missing application entry, a missing generated worker, and a worker
whose `importScripts()` target is absent. Scan WASM with byte buffers rather
than UTF-8 decoding.

- [ ] **Step 6: Run the transform tests**

Run: `node --test build/transforms.test.mjs`

Expected: all tests PASS, including the token-boundary review-focus case.

- [ ] **Step 7: Commit the transform library**

```bash
git add build/transforms.mjs build/transforms.test.mjs
git commit -m "Add safe production build transforms"
```

---

### Task 3: Atomic Production Artifact Builder

**Files:**
- Create: `build/build.mjs`
- Create: `build/build.test.mjs`
- Modify: `build/test-fixtures.mjs`
- Modify: `.gitignore`
- Modify: `package.json`

**Interfaces:**
- Consumes: `generateManifest`, Task 2 transforms, the repository source tree, and `javascript-obfuscator`.
- Produces: `buildProject({ projectRoot, outDir, manifest?, obfuscate? }): Promise<{ manifest, outDir }>` and CLI command `npm run build`.

- [ ] **Step 1: Write integration tests around a temporary fixture**

Create a minimal fixture containing `index.html`, `sw.js`, one app script, one
CSS file, the five controller/Scramjet files, a source map, a test file, and a
fake database. Pin the allowlist, metadata, and atomic failure behavior:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildProject } from "./build.mjs";
import { fixtureManifest, makeBuildFixture } from "./test-fixtures.mjs";

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

test("buildProject publishes only a validated deployable tree", async () => {
  const fixture = await makeFixture();
  const result = await buildProject({
    projectRoot: fixture.root, outDir: fixture.dist,
    manifest: fixtureManifest(), obfuscate: false,
  });
  assert.equal(result.outDir, fixture.dist);
  assert.equal(await exists(join(fixture.dist, "data/app.sqlite")), false);
  assert.equal(await exists(join(fixture.dist, "assets/app.test.js")), false);
  assert.equal(await exists(join(fixture.dist, "controller/controller.sw.js.map")), false);
  const metadata = JSON.parse(await readFile(join(fixture.dist, ".breeze-build.json"), "utf8"));
  assert.equal(metadata.workerFile, fixtureManifest().workerFile);
});

test("failed build preserves the previous artifact byte-for-byte", async () => {
  const fixture = await makeFixture();
  await mkdir(fixture.dist, { recursive: true });
  await writeFile(join(fixture.dist, "sentinel.txt"), "last-known-good");
  await rm(join(fixture.root, "sw.js"));
  await assert.rejects(() => buildProject({ projectRoot: fixture.root, outDir: fixture.dist }));
  assert.equal(await readFile(join(fixture.dist, "sentinel.txt"), "utf8"), "last-known-good");
});
```

Extend `build/test-fixtures.mjs` with
`makeBuildFixture(): Promise<{ root: string, dist: string }>` that creates the
listed fixture tree under `mkdtemp(join(tmpdir(), "breeze-build-"))`; each
required proxy file contains its own basename, the app contains
`function readableBuildMarker(){return "build-marker"}`, and `index.html`
references the app, CSS, Scramjet API, and controller API files.

- [ ] **Step 2: Run builder tests and verify failure**

Run: `node --test build/build.test.mjs`

Expected: FAIL because `build/build.mjs` does not exist.

- [ ] **Step 3: Implement explicit copying and staging**

Copy only `index.html`, `sw.js`, deployable entries under `assets/`,
`scramjet/`, and `controller/`. Skip `.test.js`, `.test.mjs`, `.map`, database
suffixes, and dotfiles. Create staging with `mkdtemp()` beside the requested
output and validate every destination through `assertInside`.

- [ ] **Step 4: Implement transforms, renames, metadata, and audit**

Rewrite staged text, scrub WASM, rename vendor files/directories, rename the
worker, stamp Breeze-owned JS/CSS filenames with the manifest salt, rewrite
references to stamped names, and write `.breeze-build.json` with:

```json
{"version":1,"workerFile":"generated-worker.js","buildSalt":"0123456789abcdef"}
```

Run `auditArtifact`. On success, rename existing `dist/` to a unique backup,
rename staging to `dist/`, and remove the backup. If publication fails, restore
the backup before rethrowing.

- [ ] **Step 5: Add conservative obfuscation**

Obfuscate only Breeze-owned `.js` and `.mjs` with these options:

```js
const OBFUSCATOR_OPTIONS = {
  compact: true,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  simplify: true,
  controlFlowFlattening: false,
  selfDefending: false,
  deadCodeInjection: false,
  splitStrings: true,
  splitStringsChunkLength: 8,
  stringArray: true,
  stringArrayThreshold: 1,
  stringArrayEncoding: ["base64"],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  target: "browser",
};
```

Exclude `assets/vendor/**`, the worker, rotated vendor directories, and the
explicit `OBFUSCATION_EXCLUSIONS` array. Extend the integration test with a
`function readableBuildMarker()` in the app fixture and assert that it is
absent when `obfuscate: true`, while a vendor marker remains readable.

- [ ] **Step 6: Add scripts and ignore generated output**

Add `build`, `dev`, and `test:build` scripts; append `npm run test:build` to
`check`; add `dist/` and `.breeze-build-*` staging/backup names to `.gitignore`.
Do not switch `start` to `dist/` until Task 7.

- [ ] **Step 7: Run builder and existing tests**

```bash
npm run test:build
npm run check
npm run build
```

Expected: all commands PASS; `dist/` contains no tests, maps, or database files.

- [ ] **Step 8: Commit the atomic builder**

```bash
git add .gitignore package.json build/build.mjs build/build.test.mjs build/test-fixtures.mjs
git commit -m "Add atomic obfuscated production build"
```

---

### Task 4: Private Application Root Primitive

**Files:**
- Create: `assets/js/b.root.mjs`
- Create: `assets/js/b.root.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Consumes: a document containing `#breeze-host`, `#breeze-app`, and `link[data-breeze-style]`.
- Produces: `mountApp(doc, report?)`, `query(selector)`, `queryAll(selector)`, `append(node)`, `listen(type, listener, options?)`, `setState(name, enabled)`, `hasState(name)`, `deepActiveElement()`, and `setStylesheetHref(name, href)`; never returns the root.

- [ ] **Step 1: Write fake-DOM unit tests**

Build small fakes for host, template, root, stylesheet links, and classList. Pin
closed mode, template removal, private ownership, style updates, and fallback.
Import `b.root.mjs` with a unique query string in each test so each case gets
fresh module-private state:

```js
let importCounter = 0;
const freshRoot = () => import(`./b.root.mjs?case=${++importCounter}`);

function fakeDocument({ shadowError } = {}) {
  const home = { nodeName: "MAIN" };
  const listeners = new Map();
  const themeClone = {
    dataset: { breezeStyle: "theme" }, href: "/assets/css/colors/default.css",
    addEventListener(type, listener) { listeners.set(type, listener); },
    dispatch(type) { listeners.get(type)?.(); },
  };
  const themeSource = {
    dataset: { breezeStyle: "theme" },
    cloneNode() { return themeClone; },
  };
  const root = {
    listeners: [],
    append() {},
    querySelector(selector) { return selector === "[data-home-root]" ? home : null; },
    querySelectorAll() { return []; },
    addEventListener(...args) { this.listeners.push(args); },
    activeElement: null,
  };
  const classes = new Set();
  const host = {
    shadowRoot: null, attachShadowCalls: [],
    classList: {
      toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    attachShadow(options) {
      this.attachShadowCalls.push(options);
      if (shadowError) throw shadowError;
      return root;
    },
    append: root.append.bind(root),
    querySelector: root.querySelector.bind(root),
    querySelectorAll: root.querySelectorAll.bind(root),
    addEventListener: root.addEventListener.bind(root),
  };
  const template = {
    content: { cloneNode() { return { nodeName: "#document-fragment" }; } },
    remove() { this.removed = true; },
  };
  const document = {
    getElementById(id) { return id === "breeze-host" ? host : id === "breeze-app" ? template : null; },
    querySelectorAll(selector) { return selector === "link[data-breeze-style]" ? [themeSource] : []; },
  };
  return { document, home, host, root, template, themeClone };
}

test("mountApp uses a closed root without exposing it", async () => {
  const { mountApp, query } = await freshRoot();
  const fixture = fakeDocument();
  mountApp(fixture.document);
  assert.deepEqual(fixture.host.attachShadowCalls, [{ mode: "closed" }]);
  assert.equal(fixture.host.shadowRoot, null);
  assert.equal(globalThis.breezeRoot, undefined);
  assert.equal(query("[data-home-root]"), fixture.home);
});

test("mountApp falls back to the host when attachShadow throws", async () => {
  const { mountApp, query } = await freshRoot();
  const fixture = fakeDocument({ shadowError: new Error("unsupported") });
  const reports = [];
  mountApp(fixture.document, (error) => reports.push(error.message));
  assert.equal(query("[data-home-root]"), fixture.home);
  assert.deepEqual(reports, ["unsupported"]);
});

test("theme updates target the root-owned stylesheet", async () => {
  const { mountApp, setStylesheetHref } = await freshRoot();
  const fixture = fakeDocument();
  mountApp(fixture.document);
  setStylesheetHref("theme", "/assets/css/colors/ocean.css");
  assert.equal(fixture.themeClone.href, "/assets/css/colors/ocean.css");
});

test("events and state stay on the private root and host", async () => {
  const { listen, mountApp, setState } = await freshRoot();
  const fixture = fakeDocument();
  mountApp(fixture.document);
  const handler = () => {};
  listen("pointerdown", handler, true);
  setState("browser-open", true);
  assert.deepEqual(fixture.root.listeners, [["pointerdown", handler, true]]);
  assert.equal(fixture.host.classList.contains("browser-open"), true);
});

test("stylesheet failures are reported without aborting mount", async () => {
  const { mountApp, query } = await freshRoot();
  const fixture = fakeDocument();
  const reports = [];
  mountApp(fixture.document, (error) => reports.push(error.message));
  fixture.themeClone.dispatch("error");
  assert.deepEqual(reports, ["Failed to load application stylesheet: theme"]);
  assert.equal(query("[data-home-root]"), fixture.home);
});
```

- [ ] **Step 2: Verify root tests fail**

Run: `node --test assets/js/b.root.test.mjs`

Expected: FAIL because `b.root.mjs` does not exist.

- [ ] **Step 3: Implement the private root operations**

Keep `root`, `host`, and stylesheet clones in module-scoped variables. Reject
calls before `mountApp` with `Error("Breeze app root is not mounted")`. Clone
each `link[data-breeze-style]` into the mounted tree, copy the template content,
remove the template, and return only `{ shadow: boolean }` from `mountApp`.
Register an `error` listener on every cloned link that calls `report` with the
style's data key without exposing its URL. Implement state changes with
`host.classList.toggle(name, Boolean(enabled))`.

- [ ] **Step 4: Add `.test.mjs` to the Node test command and run it**

Update `test:node` to run `assets/js/*.test.js` and `assets/js/*.test.mjs`.

Run: `npm run test:node`

Expected: all CommonJS and ES-module tests PASS.

- [ ] **Step 5: Commit the root primitive**

```bash
git add package.json assets/js/b.root.mjs assets/js/b.root.test.mjs
git commit -m "Add private application root primitive"
```

---

### Task 5: Activate the Closed Shadow Root

**Files:**
- Create: `assets/js/b.bootstrap.mjs`
- Create: `assets/js/b.bootstrap.test.mjs`
- Rename and modify: `assets/js/b.colors.js` to `assets/js/b.colors.mjs`
- Rename and modify: `assets/js/b.app.js` to `assets/js/b.app.mjs`
- Rename and modify: `assets/js/b.browser.js` to `assets/js/b.browser.mjs`
- Rename and modify: `assets/js/b.dropdown.js` to `assets/js/b.dropdown.mjs`
- Rename and modify: `assets/js/b.cloud.session.js` to `assets/js/b.cloud.session.mjs`
- Rename and modify: `assets/js/b.games.js` to `assets/js/b.games.mjs`
- Rename and modify: `assets/js/b.settings.js` to `assets/js/b.settings.mjs`
- Modify: `index.html`
- Modify: `assets/css/index.css`
- Modify: `assets/css/browser.css`
- Modify: `assets/css/games.css`
- Modify: `assets/css/cloud-player.css`
- Modify: `assets/css/settings.css`
- Modify: `package.json`

**Interfaces:**
- Consumes: Task 4 root operations and existing pure helper globals (`breezeHome`, `breezeBrowserUrl`, settings/game/cloud data, motion, logging).
- Produces: a single module entry that mounts the UI and initializes migrated modules sequentially; existing component globals remain behavior-compatible.

- [ ] **Step 1: Add a structural bootstrap test**

Read `index.html` and the migrated module sources. Assert that UI markup is
inside `template#breeze-app`, only `b.bootstrap.mjs` is the UI module entry,
each migrated module imports root operations, and none accesses application
elements through `document.querySelector`, `document.getElementById`, or
`document.body`:

```js
test("shadow-mounted modules do not bypass app-root", async () => {
  const files = [
    "b.colors.mjs", "b.app.mjs", "b.browser.mjs", "b.dropdown.mjs",
    "b.cloud.session.mjs", "b.games.mjs", "b.settings.mjs",
  ];
  for (const file of files) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /document\.(querySelector|getElementById)/);
    assert.doesNotMatch(source, /document\.body/);
  }
});
```

Also assert that `:host(.browser-open)`, `:host(.games-open)`,
`:host(.direct-game-open)`, `:host(.cloud-player-open)`, and
`:host(.settings-open)` exist in the relevant CSS.

- [ ] **Step 2: Verify the bootstrap test fails**

Run: `node --test assets/js/b.bootstrap.test.mjs`

Expected: FAIL because the template and migrated modules do not exist.

- [ ] **Step 3: Restructure HTML and stylesheet ownership**

Add `<div id="breeze-host"></div>` and wrap all current visible UI markup in
`<template id="breeze-app">`. Keep external Lumin, Scramjet/controller scripts,
pure helper scripts, metadata, favicon, and stylesheet declarations outside.
Mark every app stylesheet with `data-breeze-style`; mark the color link with
`data-breeze-style="theme"`. Replace the seven UI script tags with:

```html
<script type="module" src="/assets/js/b.bootstrap.mjs"></script>
```

- [ ] **Step 4: Implement ordered bootstrap**

Mount first, then import modules in dependency order:

```js
import { mountApp } from "./b.root.mjs";

mountApp(document, (error) => {
  window.dispatchEvent(new ErrorEvent("error", { error, message: error.message }));
});

for (const modulePath of [
  "./b.colors.mjs", "./b.app.mjs", "./b.browser.mjs",
  "./b.dropdown.mjs", "./b.cloud.session.mjs", "./b.games.mjs",
  "./b.settings.mjs",
]) {
  await import(modulePath);
}
```

- [ ] **Step 5: Migrate queries, state, and appended UI**

Import root operations in each migrated module. Replace initial
`document.querySelector(All)` with `query(All)`, body state with `setState`,
dropdown `document.body.appendChild(menu)` with `append(menu)`, and pointer or
scroll listeners that inspect UI targets with `listen`. Attach the settings
keydown handler through `listen` so editable targets are not retargeted to the
host. Keep fullscreen,
visibility, `document.head`, favicon, and launcher-document logic on the real
document. Change theme updates to:

```js
setStylesheetHref("theme", `/assets/css/colors/${saved}.css`);
```

- [ ] **Step 6: Convert body-state CSS to host-state CSS**

Use these exact selectors in the existing files:

```css
:host(.browser-open) { overflow: hidden; }
:host(.games-open) { overflow: hidden; }
:host(.direct-game-open) { overflow: hidden; }
:host(.cloud-player-open) { overflow: hidden; }
:host(.settings-open) { overflow: hidden; }
```

Give `#breeze-host` full-viewport block layout in document CSS and add a
`:host` reset inside the cloned app stylesheet. Preserve the outer `html, body`
background and sizing rules.

- [ ] **Step 7: Update syntax checks and run automated tests**

Replace renamed `.js` entries in `check` with `.mjs` entries, then run:

```bash
npm run check
npm run build
```

Expected: all tests and syntax checks PASS; the build audit resolves the new
module imports.

- [ ] **Step 8: Smoke-test source mode**

Run `npm run dev` and verify in the collaborative preview: home search opens a
tab, games opens and closes, settings theme/font controls work, dropdowns
dismiss on outside click, Escape closes overlays, direct games open in Breeze,
and the active browser iframe enters fullscreen. In the console verify:

```js
document.querySelector("#breeze-host").shadowRoot === null
```

Expected: `true`.

- [ ] **Step 9: Commit the shadow-root activation**

```bash
git add index.html package.json assets/js assets/css
git commit -m "Mount Breeze in a closed shadow root"
```

---

### Task 6: Build-Aware Proxy Bootstrap and Worker Rotation

**Files:**
- Create: `assets/js/b.runtime.mjs`
- Create: `assets/js/b.runtime.test.mjs`
- Modify: `assets/js/b.browser.mjs`
- Modify: `build/transforms.mjs`
- Modify: `build/transforms.test.mjs`
- Modify: `build/build.mjs`
- Modify: `index.html`
- Modify: `sw.js`

**Interfaces:**
- Consumes: generated runtime paths and renamed global strings from Tasks 1–3.
- Produces: `runtimeConfig`, `replaceControllingWorker(registrations, expectedUrl, rootScope)`, and an explicit Scramjet `Controller` config whose paths agree.

- [ ] **Step 1: Write runtime and stale-worker tests**

Pin readable source defaults and returning-client behavior:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { replaceControllingWorker, runtimeConfig } from "./b.runtime.mjs";

function registration(path, scope, calls) {
  return {
    scope,
    active: { scriptURL: new URL(path, "https://breeze.test/").href },
    installing: null,
    waiting: null,
    async unregister() { calls.push(`unregister:${path}`); return true; },
  };
}

test("runtime defaults match the readable source tree", () => {
  assert.deepEqual(runtimeConfig, {
    workerPath: "/sw.js",
    proxyPrefix: "/~/sj/",
    scramjetPath: "/scramjet/scramjet.js",
    wasmPath: "/scramjet/scramjet.wasm",
    injectPath: "/controller/controller.inject.js",
    controllerApiPath: "/controller/controller.api.js",
    utilsPath: "/assets/vendor/scramjet-utils.mjs",
    epoxyPath: "/assets/vendor/epoxy-transport.mjs",
    scramjetGlobal: "$scramjet",
    controllerGlobal: "$scramjetController",
  });
});

test("stale root-scope workers are unregistered before rotation", async () => {
  const calls = [];
  const registrations = [
    registration("/old-worker.js", "https://breeze.test/", calls),
    registration("/keep.js", "https://breeze.test/other/", calls),
  ];
  await replaceControllingWorker(
    registrations,
    new URL("/new-worker.js", "https://breeze.test/"),
    "https://breeze.test/",
  );
  assert.deepEqual(calls, ["unregister:/old-worker.js"]);
});
```

Add a transform test proving every exported runtime path becomes the manifest
value and both global-name strings rotate.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `node --test assets/js/b.runtime.test.mjs build/transforms.test.mjs`

Expected: FAIL because `b.runtime.mjs` and its rewrites are absent.

- [ ] **Step 3: Implement runtime constants and stale-worker cleanup**

Export a frozen `runtimeConfig` with the exact defaults above. Export a pure
`replaceControllingWorker` that unregisters only registrations whose scope
equals `rootScope` and whose active, installing, or waiting script URL differs
from the expected worker. Leave other scopes untouched.

- [ ] **Step 4: Make browser startup use explicit runtime configuration**

Access globals dynamically:

```js
const scramjetRuntime = globalThis[runtimeConfig.scramjetGlobal];
const controllerRuntime = globalThis[runtimeConfig.controllerGlobal];
```

Before registration, inspect registrations, remove stale root-scope workers,
and register `runtimeConfig.workerPath`. Dynamically import the configured
vendor paths. Construct `Controller` with:

```js
config: {
  prefix: runtimeConfig.proxyPrefix,
  scramjetPath: runtimeConfig.scramjetPath,
  injectPath: runtimeConfig.injectPath,
  wasmPath: runtimeConfig.wasmPath,
}
```

- [ ] **Step 5: Rewrite runtime constants and script tags in production**

Extend the runtime map to rewrite every `b.runtime.mjs` source default, the two
global-name strings, index proxy script tags, and worker `importScripts` path.
Ensure the builder stamps and rewrites the module's import specifier.

- [ ] **Step 6: Run proxy/runtime and complete checks**

```bash
node --test assets/js/b.runtime.test.mjs build/transforms.test.mjs build/build.test.mjs
npm run check
npm run build
```

Expected: all commands PASS; shipped JavaScript contains none of `/sw.js`,
`/scramjet/`, `/controller/`, `/~/sj/`, `$scramjet`, or
`$scramjetController`.

- [ ] **Step 7: Commit the coordinated proxy runtime**

```bash
git add assets/js/b.runtime.mjs assets/js/b.runtime.test.mjs assets/js/b.browser.mjs index.html sw.js build
git commit -m "Rotate proxy runtime identifiers per build"
```

---

### Task 7: Serve the Generated Artifact Safely

**Files:**
- Modify: `server.ts`
- Modify: `server.test.ts`
- Modify: `server.lifecycle.test.ts`
- Modify: `package.json`
- Modify: `ecosystem.config.js`
- Modify: `ecosystem.config.test.js`

**Interfaces:**
- Consumes: `dist/.breeze-build.json` from Task 3.
- Produces: `loadBuildMetadata(root, required)`, a built-artifact static policy, correct rotated-worker headers, and production entry points that require `dist/`.

- [ ] **Step 1: Write built-artifact request tests**

Create a temporary root with generated paths, `.breeze-build.json`, an index,
an asset, the rotated worker, and forbidden dot/source files. Add:

```ts
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppHandler } from "./server.ts";

async function builtFixture() {
  const root = await mkdtemp(join(tmpdir(), "breeze-server-build-"));
  const runtimeDir = "a1b2c";
  const metadata = { version: 1 as const, workerFile: "worker9.js", buildSalt: "0123456789abcdef" };
  await mkdir(join(root, runtimeDir), { recursive: true });
  await mkdir(join(root, ".git"), { recursive: true });
  await writeFile(join(root, "index.html"), "<title>built breeze</title>");
  await writeFile(join(root, runtimeDir, "runtime.js"), "self.runtime=true");
  await writeFile(join(root, metadata.workerFile), "self.addEventListener('fetch',()=>{})");
  await writeFile(join(root, ".breeze-build.json"), JSON.stringify(metadata));
  await writeFile(join(root, "server.ts"), "not public");
  await writeFile(join(root, ".git/config"), "not public");
  return { root, runtimeDir, metadata };
}

test("serves generated files but never metadata or source", async () => {
  const built = await builtFixture();
  const handler = createAppHandler({ root: built.root, buildMetadata: built.metadata });
  expect((await handler(new Request(`http://breeze.test/${built.runtimeDir}/runtime.js`))).status).toBe(200);
  for (const path of ["/.breeze-build.json", "/../package.json", "/server.ts", "/.git/config"]) {
    expect((await handler(new Request(`http://breeze.test${path}`))).status).toBe(404);
  }
});

test("rotated worker receives worker scope and no-cache headers", async () => {
  const built = await builtFixture();
  const handler = createAppHandler({ root: built.root, buildMetadata: built.metadata });
  const response = await handler(new Request(`http://breeze.test/${built.metadata.workerFile}`));
  expect(response.headers.get("service-worker-allowed")).toBe("/");
  expect(response.headers.get("cache-control")).toBe("no-cache");
});
```

Add lifecycle cases proving `loadBuildMetadata(root, true)` rejects missing,
malformed, version-mismatched, traversal-containing, and missing-worker
metadata.

- [ ] **Step 2: Run server tests and verify failure**

Run:

```bash
STRATUS_DISABLE_POOL_WARM=1 bun test server.test.ts server.lifecycle.test.ts
```

Expected: FAIL because built-artifact metadata is not accepted.

- [ ] **Step 3: Implement metadata loading and static policies**

Define:

```ts
type BuildMetadata = { version: 1; workerFile: string; buildSalt: string };
```

`loadBuildMetadata` reads `.breeze-build.json`, validates a plain worker
basename and 16-character lowercase hex salt, confirms the worker exists, and
throws `Production build is missing or invalid` when required. Source mode
keeps the current allowlist. Built mode allows non-hidden regular files beneath
the resolved root, still rejecting dot segments and path escapes.

- [ ] **Step 4: Apply worker-specific headers from metadata**

Use `buildMetadata?.workerFile ?? "sw.js"` for no-cache and
`Service-Worker-Allowed`. Never serve `.breeze-build.json`. Keep the cloud
catalog path relative to the selected root.

- [ ] **Step 5: Require the artifact in production entry points**

Use these scripts:

```json
{
  "start": "BREEZE_REQUIRE_BUILD=1 STATIC_DIR=dist bun run server.ts",
  "dev": "bun run server.ts"
}
```

Add to the PM2 environment:

```js
STATIC_DIR: path.join(__dirname, "dist"),
BREEZE_REQUIRE_BUILD: "1",
```

Update its test to assert both exact values.

- [ ] **Step 6: Run server, PM2, and full checks**

```bash
npm run build
npm run test:server
node --test ecosystem.config.test.js
npm run check
```

Expected: all commands PASS and `npm start` serves generated `index.html`.

- [ ] **Step 7: Commit production serving**

```bash
git add server.ts server.test.ts server.lifecycle.test.ts package.json ecosystem.config.js ecosystem.config.test.js
git commit -m "Serve only validated production artifacts"
```

---

### Task 8: Documentation and Release Verification

**Files:**
- Modify: `README.md`
- Create: `BUILD.md`
- Modify: `docs/superpowers/plans/2026-09-19-build-dom-hardening.md` (checkboxes only while executing)

**Interfaces:**
- Consumes: the completed build, shadow-root, proxy-runtime, and server workflows.
- Produces: operator instructions and evidence that independent builds rotate identifiers and remain functional.

- [ ] **Step 1: Document the exact workflows**

Update README requirements and commands:

```bash
npm install
npm run dev
npm run build
npm start
npm run check
```

Create `BUILD.md` describing the staging/publish sequence, artifact exclusions,
`.breeze-build.json`, PM2 deployment (`npm run build` before restart), rollback
by rebuilding the previous commit, and the explicit absence of identity
spoofing, canvas noise, and WebRTC manipulation.

- [ ] **Step 2: Run the complete automated suite**

Run: `npm run check`

Expected: Node tests, build tests, Bun server tests, and syntax checks PASS.

- [ ] **Step 3: Prove per-build rotation**

Run one build, copy only its metadata to a file created by `mktemp`, run a
second build, and compare `workerFile` and `buildSalt` with a read-only Node
command. Expected: both values differ. Remove the temporary metadata file.

- [ ] **Step 4: Audit the final artifact**

```bash
find dist -type f \( -name '*.map' -o -name '*.test.js' -o -name '*.test.mjs' -o -name '*.sqlite*' \)
rg -n '/scramjet/|/controller/|/sw\.js|/~/sj/|\$scramjet|\$scramjetController' dist --glob '*.js' --glob '*.mjs' --glob '*.html'
```

Expected: both commands print no matches. Confirm `.breeze-build.json` names an
existing worker and all local HTML/CSS/module references resolve.

- [ ] **Step 5: Smoke-test the built server**

Start `npm start`, attach the collaborative preview, and verify:

- home search and shortcuts open Breeze browser tabs;
- browser navigation, refresh, close, and active-iframe fullscreen work;
- games load, paginate, search, and open through proxy and direct modes;
- direct and cloud player overlays close cleanly;
- theme, Lexend/Arial selection, font size, motion, and dropdowns work;
- Escape and outside-click behavior work from inside the shadow root;
- `document.querySelector("#breeze-host").shadowRoot` is `null`;
- the worker script URL matches `.breeze-build.json`;
- no client errors are posted during the smoke path.

- [ ] **Step 6: Inspect the final diff and repository state**

```bash
git diff --check
git status --short
git log --oneline -10
```

Expected: no whitespace errors; only intentional documentation changes remain
uncommitted before the final documentation commit.

- [ ] **Step 7: Commit documentation and final verification updates**

```bash
git add README.md BUILD.md docs/superpowers/plans/2026-09-19-build-dom-hardening.md
git commit -m "Document hardened production builds"
```

- [ ] **Step 8: Run the final completion gate**

```bash
npm run check
npm run build
git status --short --branch
```

Expected: tests and build PASS; the worktree is clean except ignored `dist/`,
and the branch contains the design, plan, and implementation commits.
