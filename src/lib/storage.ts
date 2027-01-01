// Reading the `localStorage` global throws a SecurityError when storage is
// blocked (cookies disabled for the site, some embedded frames). Anything that
// touches it while a module loads or while rendering goes through here, so a
// blocked browser falls back to in-memory defaults instead of a blank page.
export type AppStorage = Pick<Storage, "getItem" | "setItem">;

const memory = new Map<string, string>();
const memoryStorage: AppStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, String(value)),
};

export function appStorage(): AppStorage {
  try {
    return localStorage;
  } catch {
    return memoryStorage;
  }
}
