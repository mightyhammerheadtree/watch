// Installs the extensions bundled with Breeze (assets/extensions/bundled.json)
// into Sapphire once, so uBlock Origin Lite is simply there. There is no
// manager UI: this only makes sure each bundled extension is installed at its
// bundled version.
import { asset } from "./asset";
import { appStorage } from "./storage";

export const STATE_KEY = "breeze_extensions";
const BASE = "assets/extensions/";

export type ExtensionState = Record<string, { version?: string; id?: string; name?: string } | undefined>;
type StateStorage = Pick<Storage, "getItem" | "setItem">;

type BundledEntry = { key: string; name?: string; file: string; version: string; sha256: string };
type FetchResponse = { ok: boolean; status?: number; json?: () => Promise<unknown>; arrayBuffer?: () => Promise<ArrayBuffer> };
type FetchFn = (url: string) => Promise<FetchResponse>;
type LogFn = (level: string, message: string) => void;

export type SapphireLike = {
  getInstalledExtensions(filter: null): { id: string }[];
  installExtension(buffer: ArrayBuffer, filename: string): Promise<string>;
};

export type EnsureOptions = {
  fetch?: FetchFn;
  storage?: StateStorage;
  subtle?: Pick<SubtleCrypto, "digest">;
  log?: LogFn;
};

export type EnsureResult = { installed: string[]; failed: { key: string; error: string }[] };

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// What was installed, per extension key: { version, id }. Storage can be
// blocked or hold junk, so reads fall back to "nothing installed".
export function readState(storage: StateStorage): ExtensionState {
  try {
    const state: unknown = JSON.parse(storage.getItem(STATE_KEY) || "{}");
    return state && typeof state === "object" && !Array.isArray(state) ? (state as ExtensionState) : {};
  } catch {
    return {};
  }
}

function writeState(storage: StateStorage, state: ExtensionState): void {
  try {
    storage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // without storage the install simply repeats next load
  }
}

export async function sha256Hex(buffer: ArrayBuffer, subtle: Pick<SubtleCrypto, "digest">): Promise<string> {
  const digest = await subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Installs every bundled extension that is missing, out of date, or no longer
// in Sapphire's store. Never throws: a failure is logged and returned so the
// browser keeps working and the next load tries again.
export async function ensureBundled(sapphire: SapphireLike, options: EnsureOptions = {}): Promise<EnsureResult> {
  const fetchFn: FetchFn = options.fetch ?? ((url) => fetch(url, { cache: "no-cache" }));
  const storage = options.storage ?? appStorage();
  const subtle = options.subtle ?? crypto.subtle;
  const log: LogFn = options.log ?? (() => {});
  const result: EnsureResult = { installed: [], failed: [] };

  let entries: BundledEntry[];
  try {
    const response = await fetchFn(asset(`${BASE}bundled.json`));
    if (!response.ok) throw new Error(`bundled.json returned ${response.status}`);
    const manifest = (await response.json?.()) as { extensions?: BundledEntry[] } | undefined;
    entries = manifest?.extensions ?? [];
  } catch (error) {
    log("error", `extensions: could not read the bundled list (${message(error)})`);
    result.failed.push({ key: "bundled.json", error: message(error) });
    return result;
  }

  const state = readState(storage);
  const present = new Set(sapphire.getInstalledExtensions(null).map((ext) => ext.id));

  for (const entry of entries) {
    const saved = state[entry.key];
    if (saved && saved.version === entry.version && saved.id && present.has(saved.id)) continue;

    try {
      const response = await fetchFn(asset(`${BASE}${entry.file}`));
      if (!response.ok) throw new Error(`${entry.file} returned ${response.status}`);
      const buffer = await response.arrayBuffer!();
      if ((await sha256Hex(buffer, subtle)) !== entry.sha256) {
        throw new Error(`checksum mismatch for ${entry.file}`);
      }
      // A constant filename keeps Sapphire's derived extension id stable, so a
      // version bump replaces this install instead of adding a second one.
      const id = await sapphire.installExtension(buffer, entry.file);
      state[entry.key] = { version: entry.version, id, name: entry.name ?? entry.key };
      writeState(storage, state);
      result.installed.push(entry.key);
      log("success", `extensions: installed ${entry.name ?? entry.key} ${entry.version}`);
    } catch (error) {
      result.failed.push({ key: entry.key, error: message(error) });
      log("error", `extensions: ${entry.name ?? entry.key} failed to install (${message(error)})`);
    }
  }
  return result;
}

// A readable label for a toolbar button. Manifests often carry a localisation
// key (`__MSG_extName__`) as their name, which is not worth showing, so fall
// back to the name recorded when the extension was installed.
export function labelFor(ext: { id: string; title?: string; name?: string }, state: ExtensionState): string {
  if (ext.title) return ext.title;
  if (ext.name && !ext.name.startsWith("__MSG_")) return ext.name;
  const saved = Object.values(state).find((entry) => entry && entry.id === ext.id);
  return saved?.name || "Extension";
}
