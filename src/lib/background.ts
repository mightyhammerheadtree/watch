// Custom background: an image behind the page, either uploaded (kept in
// IndexedDB, since an image is far too big for the settings entry in
// localStorage) or loaded from a url. applySettings decides which and calls
// applyBackground(); this file owns the layer and the stored image.
import { BACKGROUND_UPLOAD, type Settings } from "./settings";

const DB_NAME = "breeze_background";
const STORE = "image";
const KEY = "current";
const MAX_BYTES = 20 * 1024 * 1024;

let objectUrl = "";
let shown: string | null = null; // the choice on screen, so a dim change does not reload it
let request = 0; // bumped per apply so a slow read cannot land late

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const result = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// The layer is rendered by App; until it exists there is nothing to paint.
const layer = () => document.getElementById("backdrop");

function show(target: HTMLElement, url: string) {
  target.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : "";
  target.hidden = !url;
  document.documentElement.classList.toggle("has-backdrop", Boolean(url));
}

function release() {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = "";
}

export async function applyBackground(settings: Settings): Promise<void> {
  document.documentElement.style.setProperty("--backdrop-dim", String(settings.backgroundDim / 100));
  const target = layer();
  // Not remembered as shown, so the next apply paints once the layer exists.
  if (!target) return;
  const choice = settings.background;
  if (choice === shown) return;
  shown = choice;
  const token = ++request;

  if (choice !== BACKGROUND_UPLOAD) {
    release();
    show(target, choice);
    return;
  }
  let blob: Blob | null = null;
  try {
    blob = (await withStore("readonly", (store) => store.get(KEY))) ?? null;
  } catch {
    // storage blocked or cleared: fall through to no background
  }
  if (token !== request) return;
  release();
  if (blob) objectUrl = URL.createObjectURL(blob);
  show(layer() ?? target, objectUrl);
}

export async function saveUpload(file: File): Promise<void> {
  if (!file || !file.type.startsWith("image/")) throw new Error("that isn't an image");
  if (file.size > MAX_BYTES) throw new Error("that image is over 20 MB");
  await withStore("readwrite", (store) => store.put(file, KEY));
  shown = null; // the stored image changed under the same choice
}

export async function clearUpload(): Promise<void> {
  try {
    await withStore("readwrite", (store) => store.delete(KEY));
  } catch {
    // nothing stored, or storage blocked: either way there is nothing to keep
  }
}

export function resetForTests(): void {
  release();
  shown = null;
  request = 0;
}
