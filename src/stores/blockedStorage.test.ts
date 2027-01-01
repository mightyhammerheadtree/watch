// Blocked storage makes the `localStorage` global itself throw. The stores read
// it while their modules load, so that must not take the whole bundle down.
const original = Object.getOwnPropertyDescriptor(window, "localStorage")!;

function block() {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
}

afterEach(() => {
  Object.defineProperty(window, "localStorage", original);
  vi.resetModules();
});

it("the settings store loads with defaults and keeps working in memory", async () => {
  block();
  vi.resetModules();
  const { settingsStore, updateSettings } = await import("./settings");
  const { DEFAULT_SETTINGS } = await import("../lib/settings");
  expect(settingsStore.get()).toEqual(DEFAULT_SETTINGS);
  updateSettings({ searchEngine: "Bing" });
  expect(settingsStore.get().searchEngine).toBe("Bing");
});

it("the library and announcement stores load with nothing saved", async () => {
  block();
  vi.resetModules();
  const { libraryStore, toggleFavoriteGame } = await import("./library");
  expect(libraryStore.get()).toEqual({ favorites: [], recents: [] });
  toggleFavoriteGame("retro-bowl");
  expect(libraryStore.get().favorites).toEqual(["retro-bowl"]);
  const announcements = await import("./announcements");
  expect(typeof announcements.isFirstVisitNow()).toBe("boolean");
});

it("the ui store and the browser store load", async () => {
  block();
  vi.resetModules();
  await import("./ui");
  const { browserStore } = await import("../pages/browser/store");
  expect(browserStore.get().collapsed).toBe(false);
});

it("loadSettings and saveSettings survive storage that throws", async () => {
  const { loadSettings, saveSettings, DEFAULT_SETTINGS } = await import("../lib/settings");
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
  };
  expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
  expect(saveSettings(broken, { theme: "rose" }).theme).toBe("rose");
});
