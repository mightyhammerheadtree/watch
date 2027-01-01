import { settingsStore, updateSettings } from "./settings";

it("persists patches in the existing format", () => {
  updateSettings({ panicUrl: "https://example.org" });
  const saved = JSON.parse(localStorage.getItem("breeze_settings")!);
  expect(saved.panicUrl).toBe("https://example.org");
  expect(saved.v).toBe(2);
  expect(settingsStore.get().panicUrl).toBe("https://example.org");
});

it("sanitizes bad values instead of saving them", () => {
  updateSettings({ backgroundDim: 500 as any });
  expect(settingsStore.get().backgroundDim).toBe(90);
});

it("mirrors the accent to breeze:theme for the head script", () => {
  updateSettings({ theme: "rose" });
  expect(localStorage.getItem("breeze:theme")).toBe("rose");
});

it("notifies subscribers and stops after unsubscribe", () => {
  const seen: string[] = [];
  const off = settingsStore.subscribe(() => seen.push(settingsStore.get().searchEngine));
  updateSettings({ searchEngine: "Bing" });
  off();
  updateSettings({ searchEngine: "Brave" });
  expect(seen).toEqual(["Bing"]);
});

it("follows changes made by another tab", () => {
  localStorage.setItem("breeze_settings", JSON.stringify({ v: 2, panicKey: "Ctrl+Q" }));
  window.dispatchEvent(new StorageEvent("storage", { key: "breeze_settings" }));
  expect(settingsStore.get().panicKey).toBe("Ctrl+Q");
});

it("ignores storage events for unrelated keys", () => {
  const before = settingsStore.get();
  localStorage.setItem("breeze_settings", JSON.stringify({ v: 2, panicKey: "Ctrl+Q" }));
  window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
  expect(settingsStore.get()).toBe(before);
});
