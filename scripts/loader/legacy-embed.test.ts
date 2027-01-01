import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { embedLegacy } from "./legacy-embed.mjs";

const LEGACY_SW = readFileSync(join(import.meta.dir, "../../assets/legacy/sw.js"), "utf8");

// Stands in for sj.all.js (which sets the loader on globalThis; a var reaches
// the same name here): a worker that, like 1.1.0's, opens its database with
// no upgrade step when constructed and adds a message listener of its own.
const FAKE_SJ = `var $scramjetLoadWorker = () => ({
  ScramjetServiceWorker: class {
    constructor() { log.push("worker opens db"); indexedDB.open("$scramjet", 1); addEventListener("message", () => {}); }
    async loadConfig() { this.config ??= { prefix: "/c/assets/legacy/p/" }; }
    route({ request }) { return request.url.startsWith("https://copy.test/c/assets/legacy/p/"); }
    async fetch({ request }) { return "proxied " + request.url; }
  },
});`;

const TWO_X = `var $scramjetController = 1; addEventListener("fetch", (e) => { if (e.request.url.includes("/~/sj/")) e.respondWith("2.x"); });`;

// Runs a worker script the way the loader runs a payload (scripts/loader/sw.js
// payloadOf): as a function body with addEventListener collecting listeners.
function runPayload(code: string) {
  const got: Record<string, ((event: unknown) => void)[]> = {};
  const log: string[] = [];
  const stores: string[] = [];
  const self = {
    registration: { scope: "https://copy.test/c/" },
    addEventListener: (type: string, listener: (event: unknown) => void) => (got[type] ??= []).push(listener),
  };
  const indexedDB = {
    open(name: string, version: number) {
      const request: any = {};
      log.push(`open ${name} v${version}`);
      queueMicrotask(() => {
        request.result = { objectStoreNames: { contains: (n: string) => stores.includes(n) }, createObjectStore: (n: string) => stores.push(n), close() {} };
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  const navigator = { userAgent: "Chrome" };
  new Function("self", "indexedDB", "navigator", "log", "addEventListener", "fetch", code).call(
    self,
    self,
    indexedDB,
    navigator,
    log,
    self.addEventListener,
    async () => "network",
  );
  return { got, log, stores };
}

function offer(listeners: ((event: unknown) => void)[], url: string) {
  let answer: unknown = null;
  for (const listener of listeners) {
    listener({ request: { url }, respondWith: (r: unknown) => (answer = r) });
    if (answer) return answer;
  }
  return null;
}

describe("embedLegacy", () => {
  test("adds the 1.x worker's listeners next to the 2.x worker's, rooted at assets/legacy/ under the scope", async () => {
    const { got } = runPayload(embedLegacy(TWO_X, LEGACY_SW, FAKE_SJ));
    expect(got.fetch).toHaveLength(2);
    expect(await offer(got.fetch!, "https://copy.test/c/~/sj/x")).toBe("2.x");
    expect(await offer(got.fetch!, "https://copy.test/c/assets/legacy/p/https%3A%2F%2Fexample.com%2F")).toBe(
      "proxied https://copy.test/c/assets/legacy/p/https%3A%2F%2Fexample.com%2F",
    );
    // The folder's own files are left to the loader.
    expect(offer(got.fetch!, "https://copy.test/c/assets/legacy/sj.all.js")).toBeNull();
    // The 1.x worker's own message listener and breeze's config reload.
    expect(got.message).toHaveLength(2);
  });

  test("opens the database with its stores before the 1.x worker can open it empty", async () => {
    const { log, stores } = runPayload(embedLegacy(TWO_X, LEGACY_SW, FAKE_SJ));
    expect(log.slice(0, 3)).toEqual(["open $scramjet v1", "worker opens db", "open $scramjet v1"]);
    await Promise.resolve();
    expect(stores).toEqual(["config", "cookies", "redirectTrackers", "referrerPolicies", "publicSuffixList"]);
  });

  test("keeps the 1.x worker's top-level names out of the 2.x worker's scope", () => {
    expect(() => runPayload(embedLegacy(`${TWO_X} const scramjet = 2, PROXIED = 3, BASE = 4;`, LEGACY_SW, FAKE_SJ))).not.toThrow();
  });

  test("refuses a legacy worker whose imports it cannot inline", () => {
    expect(() => embedLegacy(TWO_X, LEGACY_SW.replace('importScripts("./sj.all.js");', ""), FAKE_SJ)).toThrow();
    expect(() => embedLegacy(TWO_X, `${LEGACY_SW}\nimportScripts("./other.js");`, FAKE_SJ)).toThrow();
  });
});
