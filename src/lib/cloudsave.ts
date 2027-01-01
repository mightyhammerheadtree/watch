// Cloud saves: a snapshot of this origin's storage for one slot, packed into a
// single gzip blob the account server keeps as-is (server/accounts.ts saves).
//
// Games run on this origin (directly, or through the proxy, which keeps a
// site's storage here too), so their progress is whatever they left in
// localStorage and IndexedDB. Breeze's own keys all start with "breeze", so:
//   games    every localStorage key and IndexedDB database that isn't ours
//   browser  bookmarks, and the proxy's databases (its cookies, so sites stay signed in)
//   settings the rest of breeze's keys: settings, favourites, music, history
// Restoring writes what the save holds over what is here; anything the save
// does not mention is left alone.
import { ACCOUNT_KEY } from "./account";
import { AD_STORAGE_KEY } from "./ads";
import { STATE_KEY as EXTENSIONS_KEY } from "./extensions";

export type SlotId = "games" | "browser" | "settings";

export const SLOTS: { id: SlotId; label: string; description: string }[] = [
  { id: "games", label: "Games", description: "Progress and saves from every game." },
  { id: "browser", label: "Browser", description: "Bookmarks and the sites you're signed in to." },
  { id: "settings", label: "Settings", description: "Settings, favourites, history and music playlists." },
];

const BROWSER_KEYS = new Set(["breeze_bookmarks", "breeze_browser_collapsed"]);
// This device's own: the sign-in itself, installed extensions (their files
// live in a database that is not saved) and the ad clock.
const DEVICE_KEYS = new Set([ACCOUNT_KEY, EXTENSIONS_KEY, AD_STORAGE_KEY]);
// The custom background (one big image), extension packages and any download
// cache (Unity's UnityCache, Emscripten's preload cache) are not progress.
const DEVICE_DB = /^(breeze_background|sapphire_extensions)$|cache/i;
// The 2.x proxy's cookie jar. The production build swaps this literal for a
// same-length "__" token, per build, in the proxy and in this bundle alike
// (scripts/runtime-manifest.mjs), so it always names the running build's
// database. A save calls it CONTROLLER_ALIAS instead, so it still lands in the
// right place after a deploy; an earlier build's leftover jar is never saved.
const CONTROLLER_DB = "__scramjet_controller";
const CONTROLLER_ALIAS = ":controller";
const isControllerDb = (name: string) => name.length === CONTROLLER_DB.length && /^__\w+$/.test(name);
// The 1.1.0 engine ships unscrubbed, so its database keeps its real name. Spelled
// in pieces the scrub cannot match, as in ProxySection's LEGACY_LABEL.
const LEGACY_DB = ["$scram", "jet"].join(typeof window === "undefined" ? " " : "");

function slotOfKey(key: string): SlotId | null {
  if (DEVICE_KEYS.has(key)) return null;
  if (BROWSER_KEYS.has(key)) return "browser";
  return key.startsWith("breeze") ? "settings" : "games";
}

function slotOfDb(name: string): SlotId | null {
  if (name === CONTROLLER_DB || name === LEGACY_DB) return "browser";
  if (isControllerDb(name)) return null;
  return DEVICE_DB.test(name) ? null : "games";
}

type IndexDump = { name: string; keyPath: string | string[]; unique: boolean; multiEntry: boolean };
type StoreDump = {
  name: string;
  keyPath: string | string[] | null;
  autoIncrement: boolean;
  indexes: IndexDump[];
  keys: IDBValidKey[];
  values: unknown[];
};
type DbDump = { name: string; version: number; stores: StoreDump[] };
type Snapshot = { version: 1; local: [string, string][]; dbs: DbDump[] };

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function databaseNames(): Promise<{ name: string; version: number }[]> {
  // Firefox before 126 cannot list databases; its games are then skipped.
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return [];
  const list = await indexedDB.databases();
  return list.flatMap((db) => (db.name ? [{ name: db.name, version: db.version ?? 0 }] : []));
}

async function dumpDb(name: string): Promise<DbDump> {
  const db = await done(indexedDB.open(name));
  try {
    const names = [...db.objectStoreNames];
    if (!names.length) return { name, version: db.version, stores: [] };
    const tx = db.transaction(names, "readonly");
    // Every request is made before the first await, so the transaction stays open.
    const stores = await Promise.all(
      names.map(async (storeName): Promise<StoreDump> => {
        const store = tx.objectStore(storeName);
        const indexes = [...store.indexNames].map((indexName) => {
          const index = store.index(indexName);
          return { name: indexName, keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry };
        });
        const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
        return { name: storeName, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes, keys, values };
      }),
    );
    return { name, version: db.version, stores };
  } finally {
    db.close();
  }
}

async function restoreDb(dump: DbDump, onBlocked: () => void): Promise<void> {
  const existing = (await databaseNames()).find((db) => db.name === dump.name)?.version ?? 0;
  // Never below the version here: a game opening its database at the version
  // it knows would fail on a newer one, and an older one cannot be opened.
  const open = indexedDB.open(dump.name, Math.max(existing, dump.version, 1));
  open.onblocked = onBlocked;
  open.onupgradeneeded = () => {
    const db = open.result;
    for (const store of dump.stores) {
      if (db.objectStoreNames.contains(store.name)) continue;
      const created = db.createObjectStore(store.name, { keyPath: store.keyPath, autoIncrement: store.autoIncrement });
      for (const index of store.indexes) {
        created.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
      }
    }
  };
  const db = await done(open);
  try {
    const stores = dump.stores.filter((store) => db.objectStoreNames.contains(store.name));
    if (!stores.length) return;
    const tx = db.transaction(stores.map((store) => store.name), "readwrite");
    for (const dumped of stores) {
      const store = tx.objectStore(dumped.name);
      store.clear();
      dumped.values.forEach((value, i) => (store.keyPath === null ? store.put(value, dumped.keys[i]) : store.put(value)));
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// ---- packing ----
//
// IndexedDB holds structured-clone values (dates, typed arrays, blobs, maps),
// which JSON cannot carry. They are written as tagged objects; their bytes go
// after the JSON rather than into it as base64:
//   [u32 LE json length][json][bytes…]   then gzipped as a whole.

const TAG = "\u0000breeze";
type Span = [offset: number, length: number];

const TYPED_ARRAYS = {
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array,
  Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView,
} as const;
type TypedName = keyof typeof TYPED_ARRAYS;

// Blob contents can only be read asynchronously, so they are all read up
// front and looked up while the JSON is written.
async function readBlobs(values: unknown[]): Promise<Map<Blob, Uint8Array>> {
  const blobs = new Map<Blob, Uint8Array>();
  const seen = new Set<object>();
  const stack = [...values];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    if (value instanceof Blob) blobs.set(value, new Uint8Array());
    else if (value instanceof Map) for (const [key, item] of value) stack.push(key, item);
    else if (value instanceof Set) stack.push(...value);
    else if (!ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)) stack.push(...Object.values(value));
  }
  await Promise.all([...blobs.keys()].map(async (blob) => blobs.set(blob, new Uint8Array(await blob.arrayBuffer()))));
  return blobs;
}

async function pack(snapshot: Snapshot): Promise<Blob> {
  const blobs = await readBlobs(snapshot.dbs.flatMap((db) => db.stores.flatMap((store) => [store.keys, store.values])));
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bytes = (data: Uint8Array): Span => {
    chunks.push(data);
    offset += data.byteLength;
    return [offset - data.byteLength, data.byteLength];
  };
  // `this[key]` is the value before toJSON ran (a Date is still a Date).
  const json = JSON.stringify(snapshot, function (this: Record<string, unknown>, key: string, value: unknown) {
    const raw = this[key];
    if (raw instanceof Date) return { [TAG]: "Date", v: raw.getTime() };
    if (raw instanceof ArrayBuffer) return { [TAG]: "ArrayBuffer", b: bytes(new Uint8Array(raw)) };
    if (ArrayBuffer.isView(raw)) {
      return { [TAG]: raw.constructor.name, b: bytes(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)) };
    }
    if (raw instanceof Blob) {
      return { [TAG]: "Blob", type: raw.type, name: raw instanceof File ? raw.name : null, b: bytes(blobs.get(raw)!) };
    }
    if (raw instanceof Map) return { [TAG]: "Map", v: [...raw] };
    if (raw instanceof Set) return { [TAG]: "Set", v: [...raw] };
    if (raw === undefined && key !== "") return { [TAG]: "undefined" };
    if (typeof raw === "bigint") return { [TAG]: "BigInt", v: raw.toString() };
    if (typeof raw === "number" && !Number.isFinite(raw)) return { [TAG]: "Number", v: String(raw) };
    return value;
  });
  const text = new TextEncoder().encode(json);
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, text.byteLength, true);
  const stream = new Blob([length, text, ...chunks] as BlobPart[]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

async function unpack(blob: Blob): Promise<Snapshot> {
  const data = new Uint8Array(await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const length = new DataView(data.buffer).getUint32(0, true);
  const base = 4 + length;
  // A copy each, so every revived value owns its own buffer.
  const bytes = ([at, size]: Span) => data.slice(base + at, base + at + size);
  const snapshot: unknown = JSON.parse(new TextDecoder().decode(data.subarray(4, base)), (_key, value: unknown) => {
    if (!value || typeof value !== "object" || !(TAG in value)) return value;
    const tagged = value as Record<string, unknown>;
    const type = tagged[TAG];
    if (type === "Date") return new Date(tagged.v as number);
    if (type === "ArrayBuffer") return bytes(tagged.b as Span).buffer;
    if (type === "Blob") {
      const parts = [bytes(tagged.b as Span)];
      const options = { type: String(tagged.type ?? "") };
      return typeof tagged.name === "string" ? new File(parts, tagged.name, options) : new Blob(parts, options);
    }
    if (type === "Map") return new Map(tagged.v as [unknown, unknown][]);
    if (type === "Set") return new Set(tagged.v as unknown[]);
    if (type === "undefined") return undefined;
    if (type === "BigInt") return BigInt(tagged.v as string);
    if (type === "Number") return Number(tagged.v);
    if (typeof type === "string" && type in TYPED_ARRAYS) {
      const View = TYPED_ARRAYS[type as TypedName] as unknown as new (buffer: ArrayBuffer) => ArrayBufferView;
      return new View(bytes(tagged.b as Span).buffer);
    }
    return value;
  });
  if (!snapshot || typeof snapshot !== "object" || (snapshot as Snapshot).version !== 1) throw new Error("that save can't be read");
  return snapshot as Snapshot;
}

/** Everything this device holds for one slot, ready to upload. */
export async function takeSnapshot(slot: SlotId): Promise<Blob> {
  const local: [string, string][] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key !== null && slotOfKey(key) === slot) local.push([key, localStorage.getItem(key) ?? ""]);
  }
  const dbs: DbDump[] = [];
  for (const { name } of await databaseNames()) {
    if (slotOfDb(name) !== slot) continue;
    const dump = await dumpDb(name);
    dbs.push(name === CONTROLLER_DB ? { ...dump, name: CONTROLLER_ALIAS } : dump);
  }
  return pack({ version: 1, local, dbs });
}

/** Writes a downloaded save over this device's storage for that slot. Reload afterwards. */
export async function applySnapshot(slot: SlotId, blob: Blob, onBlocked: () => void): Promise<void> {
  const snapshot = await unpack(blob);
  // A save only ever writes into its own slot, and never the sign-in.
  for (const [key, value] of snapshot.local) {
    if (slotOfKey(key) === slot) localStorage.setItem(key, value);
  }
  for (const db of snapshot.dbs) {
    const name = db.name === CONTROLLER_ALIAS ? CONTROLLER_DB : db.name;
    if (slotOfDb(name) === slot) await restoreDb({ ...db, name }, onBlocked);
  }
}
