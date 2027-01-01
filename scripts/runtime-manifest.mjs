// Per-build anti-fingerprinting manifest (ported from cherri-v3's
// build/runtime-manifest.mjs, trimmed to breeze's runtime).
//
// Every production build gets a fresh set of nonces so the shipped proxy has
// no stable byte a network filter can match: the two vendor directories, the
// vendor file names and the worker, the window globals the proxy hangs off,
// the proxy url prefix, a curated set of dom ids/classes, and the Scramjet
// fingerprint literals that otherwise appear verbatim in the vendor chunks and
// the wasm. generateManifest() rolls them; definesFor() turns them into the
// runtime path strings the app bundle is compiled against; the dev defaults
// are exactly today's literals so `npm run dev` and vitest see no change.
import { randomBytes } from "node:crypto";

const ALPHA = "abcdefghijklmnopqrstuvwxyz0123456789";

// The window globals the proxy defines (vendor scramjet.js/controller.api.js)
// and the app + sw.js read. Renamed consistently everywhere so the pair that
// used to spell "$scramjet"/"$scramjetController" no longer does.
export const GLOBAL_NAMES = ["$scramjet", "$scramjetController"];

// Dom ids to rotate. Deliberately tiny: see the long note in postbuild.mjs on
// the id/class desync hazard. `launch-screen` is the disguise splash's id, and
// it is also used as a class on the same element (class="launch-screen",
// `.launch-screen` rules). Rotating it is only safe because every occurrence —
// id attr, class attr, getElementById, `#launch-screen` and `.launch-screen`
// selectors — is rewritten to the SAME nonce (see the reconciliation below),
// so the element and its styles stay in sync.
export const DOM_IDS = ["launch-screen"];

// Classes to rotate. Same single token as the id for the reason above; it is
// the only breeze class that is a safe whole-token rename. (root/overlay-root
// and every tailwind/component class are left alone — see postbuild.mjs.)
export const ROTATE_CLASSES = ["launch-screen"];

// Vendor runtime files, grouped by the directory they ship in.
export const VENDOR_FILES = {
  scramjet: ["scramjet.js", "scramjet.wasm"],
  controller: ["controller.api.js", "controller.inject.js", "controller.sw.js"],
};

// What a byte-level content filter would match in the shipped proxy. Derived
// by grepping breeze's own scramjet/*.js, controller/*.js and scramjet.wasm —
// only literals that actually appear are listed, so every one must still be
// gone after the scrub (the guard in postbuild.mjs fails the build otherwise).
// cherri-only tokens (libcurl*, $riptideRouter, $sapphireRouter,
// riptide-sw-router, sapphire-sw-router, RiptideController, cherri-popups) are
// dropped: none of them occur in these files, and breeze has no
// riptide/sapphire worker. The wisp transports (assets/vendor/*-transport.mjs,
// libcurl and epoxy alike) ship under their own names, like epoxy always has.
//
// Sorted longest-first at use so `$scramjet$setrealmfn` is scrubbed before the
// bare `scramjet`; the bare three (SCRAMJET/Scramjet/scramjet) are the catch-all
// that also neutralises substrings like `/scramjet/`, `scramjet.js` and
// `scramjet.codec.encode` in the wasm.
export const FINGERPRINT_LITERALS = [
  "$scramjet$wrappostmessage",
  "$scramjet$pushsourcemap",
  "$scramjet$messagetype",
  "$scramjet$setrealmfn",
  "$scramjet$tempunused",
  "$scramjet$temploc",
  "$scramjet$rewrite",
  "$scramjet$import",
  "$scramjet$origin",
  "$scramjet$tryset",
  "$scramjet$clean",
  "$scramjet$prop",
  "$scramjet$meta",
  "$scramjet$wrap",
  "$scramjet$data",
  "$scramjet__",
  "__scramjet_controller_channel",
  "__scramjet_controller",
  "scramjet-attr-script-source-src",
  "scramjet-attr-",
  "scramjet-attr",
  "scramjet-injected",
  "SCRAMJETCLIENTNAME",
  "SCRAMJETCLIENT",
  "ScramjetFetchTrackedClient",
  "ScramjetFetchHandler",
  "ScramjetHeaders",
  "ScramjetClient",
  "ScramjetFrame",
  "ERROR FROM SCRAMJET INTERNALS",
  "SCRAMJET FUNCTION INTERCEPT",
  "scramjet original onevent function",
  "scramjet realm pollutant",
  "scramjet client global",
  "attempted to initialize a scramjet client, but one is already loaded - this is very bad",
  "YOU NEED TO USE `new ScramjetFrame()`! DIRECT IFRAMES WILL NOT WORK",
  "@mercuryworkshop/scramjet",
  "SCRAMJET",
  "Scramjet",
  "scramjet",
];

// Today's literals. engine.ts resolves these relative to the service-worker
// scope (new URL(rel, scope)) and registers the worker with asset(swFile), so
// every path here is bare-relative (no leading slash) — the same shape nonce
// paths take, so dev and prod differ only in the bytes.
export const DEV_RUNTIME = {
  proxyPrefix: "~/sj/",
  scramjetPath: "scramjet/scramjet.js",
  wasmPath: "scramjet/scramjet.wasm",
  injectPath: "controller/controller.inject.js",
  controllerApiPath: "controller/controller.api.js",
  swFile: "sw.js",
};

function nonce(len) {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += ALPHA[bytes[i] % ALPHA.length];
  return out;
}

function uniqueNonces(count, len) {
  const set = new Set();
  while (set.size < count) set.add(nonce(len));
  return [...set];
}

function extensionOf(name) {
  return name.slice(name.lastIndexOf("."));
}

// A replacement the SAME length as the literal. Length parity is what lets the
// wasm scrub overwrite in place (scrubWasm) without shifting every following
// byte, and keeps `$`/`__`/`-`/capitalised shapes so the result still looks
// like an identifier rather than a flag a scanner could pattern-match.
function sameLengthToken(literal, seed) {
  if (literal.length <= seed.length) return seed.slice(0, literal.length);
  let out = seed;
  while (out.length < literal.length) out += seed;
  out = out.slice(0, literal.length);
  if (literal.startsWith("$") && !out.startsWith("$")) out = "$" + out.slice(1);
  if (literal.startsWith("__")) out = "__" + out.slice(2);
  if (literal.endsWith("-")) out = out.slice(0, -1) + "-";
  if (/^[A-Z]/.test(literal) && !/^[A-Z]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
  return out;
}

export function generateManifest() {
  const dirs = uniqueNonces(2, 5);
  const salt = randomBytes(8).toString("hex");
  const proxyPrefix = nonce(6) + "/";

  const files = {};
  const fileNonces = uniqueNonces(
    VENDOR_FILES.scramjet.length + VENDOR_FILES.controller.length + 1,
    6,
  );
  let cursor = 0;
  for (const group of [VENDOR_FILES.scramjet, VENDOR_FILES.controller]) {
    for (const original of group) files[original] = fileNonces[cursor++] + extensionOf(original);
  }
  const swFile = fileNonces[cursor++] + ".js";

  const globalNonces = uniqueNonces(GLOBAL_NAMES.length, 7);
  const globals = {};
  GLOBAL_NAMES.forEach((name, i) => (globals[name] = "_" + globalNonces[i]));

  const idNonces = uniqueNonces(DOM_IDS.length, 7);
  const ids = {};
  DOM_IDS.forEach((id, i) => (ids[id] = "_" + idNonces[i]));

  const classNonces = uniqueNonces(ROTATE_CLASSES.length, 7);
  const classes = {};
  ROTATE_CLASSES.forEach((name, i) => (classes[name] = "_" + classNonces[i]));

  // Any name that is both an id and a class (launch-screen) MUST get one nonce
  // in both maps, or the id passes and the class passes write two different
  // names onto the one element and its stylesheet, collapsing the splash.
  for (const name of Object.keys(classes)) {
    if (name in ids) classes[name] = ids[name];
  }

  const fpNonces = uniqueNonces(FINGERPRINT_LITERALS.length, 12);
  const fingerprints = {};
  FINGERPRINT_LITERALS.forEach((literal, i) => {
    fingerprints[literal] = sameLengthToken(literal, "_" + fpNonces[i]);
  });
  // Keep the `scramjet-attr-` / `scramjet-attr` prefix relationship so a value
  // Scramjet builds as `scramjet-attr-` + suffix still reads as one token.
  if (fingerprints["scramjet-attr"] && fingerprints["scramjet-attr-"]) {
    fingerprints["scramjet-attr-"] = fingerprints["scramjet-attr"] + "-";
  }

  return {
    salt,
    scramjetDir: dirs[0],
    controllerDir: dirs[1],
    files,
    swFile,
    globals,
    ids,
    classes,
    fingerprints,
    proxyPrefix,
  };
}

// The runtime path strings the app bundle is compiled against (vite `define`
// __BREEZE_RUNTIME__ in build.mjs). All bare-relative, matching DEV_RUNTIME:
// engine.ts resolves them against the worker scope / document, so the same
// values work at the server root, in the blob launcher and at a deep CDN path.
// `null` (dev / vitest) returns today's literals.
export function definesFor(manifest) {
  if (!manifest) return { ...DEV_RUNTIME };
  return {
    proxyPrefix: manifest.proxyPrefix,
    scramjetPath: `${manifest.scramjetDir}/${manifest.files["scramjet.js"]}`,
    wasmPath: `${manifest.scramjetDir}/${manifest.files["scramjet.wasm"]}`,
    injectPath: `${manifest.controllerDir}/${manifest.files["controller.inject.js"]}`,
    controllerApiPath: `${manifest.controllerDir}/${manifest.files["controller.api.js"]}`,
    swFile: manifest.swFile,
  };
}
