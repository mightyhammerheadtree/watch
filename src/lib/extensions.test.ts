import { createHash, webcrypto } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { STATE_KEY, ensureBundled, labelFor, readState, sha256Hex } from "./extensions";

// vitest runs from the repo root.
const root = process.cwd();

const BYTES = new Uint8Array([1, 2, 3, 4]).buffer;
const SHA = createHash("sha256").update(Buffer.from(BYTES)).digest("hex");

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => void data.set(key, String(value)),
    data,
  };
}

function fakeSapphire({ installed = [] as string[], failWith = null as Error | null } = {}) {
  const calls: { size: number; filename: string }[] = [];
  return {
    calls,
    getInstalledExtensions: (_filter: null) => installed.map((id) => ({ id })),
    async installExtension(buffer: ArrayBuffer, filename: string) {
      calls.push({ size: buffer.byteLength, filename });
      if (failWith) throw failWith;
      return "ext-id-1";
    },
  };
}

function fakeFetch({ version = "1.0", sha256 = SHA, zipOk = true } = {}) {
  const requested: string[] = [];
  const fetchFn = async (url: string) => {
    requested.push(url);
    if (url.endsWith("bundled.json")) {
      return {
        ok: true,
        json: async () => ({
          extensions: [{ key: "ubol", name: "uBlock Origin Lite", file: "ubol.zip", version, sha256 }],
        }),
      };
    }
    return { ok: zipOk, status: zipOk ? 200 : 404, arrayBuffer: async () => BYTES };
  };
  fetchFn.requested = requested;
  return fetchFn;
}

type RunOverrides = {
  storage?: Pick<Storage, "getItem" | "setItem">;
  sapphire?: ReturnType<typeof fakeSapphire>;
  fetch?: ReturnType<typeof fakeFetch>;
};

function run(overrides: RunOverrides = {}) {
  const storage = overrides.storage ?? memoryStorage();
  const sapphire = overrides.sapphire ?? fakeSapphire();
  const fetch = overrides.fetch ?? fakeFetch();
  const logs: [string, string][] = [];
  const result = ensureBundled(sapphire, {
    fetch,
    storage,
    subtle: webcrypto.subtle,
    log: (level: string, message: string) => logs.push([level, message]),
  });
  return { storage, sapphire, fetch, logs, result };
}

it("installs a bundled extension on first run and remembers its version and id", async () => {
  const { storage, sapphire, result } = run();
  const outcome = await result;

  expect(outcome.installed).toEqual(["ubol"]);
  expect(sapphire.calls).toEqual([{ size: 4, filename: "ubol.zip" }]);
  expect(JSON.parse(storage.getItem(STATE_KEY) ?? "null")).toEqual({
    ubol: { version: "1.0", id: "ext-id-1", name: "uBlock Origin Lite" },
  });
});

it("does nothing when the installed version is current and still present", async () => {
  const storage = memoryStorage({
    [STATE_KEY]: JSON.stringify({ ubol: { version: "1.0", id: "ext-id-1" } }),
  });
  const { sapphire, fetch, result } = run({ storage, sapphire: fakeSapphire({ installed: ["ext-id-1"] }) });
  const outcome = await result;

  expect(outcome.installed).toEqual([]);
  expect(sapphire.calls.length).toBe(0);
  expect(fetch.requested.filter((url: string) => url.endsWith(".zip"))).toEqual([]);
});

it("reinstalls when the bundled version changes", async () => {
  const storage = memoryStorage({
    [STATE_KEY]: JSON.stringify({ ubol: { version: "0.9", id: "ext-id-1" } }),
  });
  const { sapphire, result } = run({ storage, sapphire: fakeSapphire({ installed: ["ext-id-1"] }) });
  await result;

  expect(sapphire.calls.length).toBe(1);
  expect(JSON.parse(storage.getItem(STATE_KEY) ?? "null").ubol.version).toBe("1.0");
});

it("reinstalls when site data was cleared and the extension is gone", async () => {
  const storage = memoryStorage({
    [STATE_KEY]: JSON.stringify({ ubol: { version: "1.0", id: "ext-id-1" } }),
  });
  const { sapphire, result } = run({ storage, sapphire: fakeSapphire({ installed: [] }) });
  await result;

  expect(sapphire.calls.length).toBe(1);
});

it("a failed install is reported, never thrown, and is retried next time", async () => {
  const { storage, logs, result } = run({ sapphire: fakeSapphire({ failWith: new Error("boom") }) });
  const outcome = await result;

  expect(outcome.installed.length).toBe(0);
  expect(outcome.failed.length).toBe(1);
  expect(storage.getItem(STATE_KEY)).toBe(null);
  expect(logs.some(([level]) => level === "error")).toBeTruthy();
});

it("a download that does not match its recorded checksum is never installed", async () => {
  const { sapphire, result } = run({ fetch: fakeFetch({ sha256: "0".repeat(64) }) });
  const outcome = await result;

  expect(sapphire.calls.length).toBe(0);
  expect(outcome.failed[0]!.error).toMatch(/checksum/);
});

it("a missing zip is reported as a failure instead of crashing", async () => {
  const { sapphire, result } = run({ fetch: fakeFetch({ zipOk: false }) });
  const outcome = await result;

  expect(sapphire.calls.length).toBe(0);
  expect(outcome.failed.length).toBe(1);
});

it("unusable storage still installs and does not throw", async () => {
  const broken = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  const { sapphire, result } = run({ storage: broken });
  const outcome = await result;

  expect(sapphire.calls.length).toBe(1);
  expect(outcome.installed).toEqual(["ubol"]);
});

it("a corrupt state value is treated as nothing installed", async () => {
  const storage = memoryStorage({ [STATE_KEY]: "{not json" });
  const { sapphire, result } = run({ storage });
  await result;

  expect(sapphire.calls.length).toBe(1);
});

it("bundled.json records the real checksum of every bundled zip", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "assets/extensions/bundled.json"), "utf8"));
  expect(manifest.extensions.length > 0).toBeTruthy();
  for (const entry of manifest.extensions) {
    const bytes = fs.readFileSync(path.join(root, "assets/extensions", entry.file));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
    expect(entry.version).toMatch(/^\d/);
  }
});

it("the install records the display name so the toolbar button has a readable label", async () => {
  const { storage, result } = run();
  await result;
  expect(JSON.parse(storage.getItem(STATE_KEY) ?? "null").ubol.name).toBe("uBlock Origin Lite");
});

it("labelFor prefers the action title, then a real name, and never shows a message key", () => {
  const state = { ubol: { version: "1.0", id: "ext-id-1", name: "uBlock Origin Lite" } };

  expect(labelFor({ id: "x", title: "Block ads", name: "Thing" }, state)).toBe("Block ads");
  expect(labelFor({ id: "x", title: "", name: "Real Name" }, state)).toBe("Real Name");
  expect(labelFor({ id: "ext-id-1", title: "", name: "__MSG_extName__" }, state)).toBe("uBlock Origin Lite");
  expect(labelFor({ id: "other", title: "", name: "__MSG_extName__" }, state)).toBe("Extension");
  expect(labelFor({ id: "other" }, {})).toBe("Extension");
});

it("the vendored sapphire bundle exists, exports Sapphire, and shares scramjet's ManagedPlugin", () => {
  const bundle = fs.readFileSync(path.join(root, "assets/vendor/sapphire.mjs"), "utf8");

  expect(bundle).toMatch(/export\{[^}]*\bas Sapphire\b/);
  expect(bundle.includes('from"./scramjet-utils.mjs"')).toBeTruthy();
  expect(!bundle.includes("@mercuryworkshop/scramjet-controller")).toBeTruthy();
});


it("readState and sha256Hex are usable on their own", async () => {
  expect(readState(memoryStorage({ [STATE_KEY]: "[1]" }))).toEqual({});
  expect(readState(memoryStorage())).toEqual({});
  expect(await sha256Hex(BYTES, webcrypto.subtle)).toBe(SHA);
});

it("fetches the bundle from the document-relative extensions folder", async () => {
  const { fetch, result } = run();
  await result;
  expect(fetch.requested[0]).toBe(new URL("assets/extensions/bundled.json", document.baseURI).href);
});
