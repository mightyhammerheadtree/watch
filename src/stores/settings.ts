import { SETTINGS_KEY, LEGACY_THEME_KEY, loadSettings, saveSettings, type Settings } from "../lib/settings";
import { appStorage } from "../lib/storage";
import { createStore } from "./createStore";

export const settingsStore = createStore<Settings>(loadSettings(appStorage()));

// Sanitizes, saves under the existing key (mirroring breeze:theme, which the
// head script reads before paint) and notifies. Saving happens before the
// store changes, because applySettings hands appearance to b.appearance.js,
// which reads the settings back out of localStorage.
export function updateSettings(patch: Partial<Settings>): void {
  settingsStore.set(saveSettings(appStorage(), { ...settingsStore.get(), ...patch }));
}

export const useSettings = (): Settings => settingsStore.use((settings) => settings);

function reloadFromStorage() {
  const next = loadSettings(appStorage());
  // Another tab's save can echo our own; keep the reference stable then.
  if (JSON.stringify(next) !== JSON.stringify(settingsStore.get())) settingsStore.set(next);
}

// Another tab saved settings: stay in sync. `key` is null when storage was cleared.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === SETTINGS_KEY || event.key === LEGACY_THEME_KEY) reloadFromStorage();
});

export function resetForTests(): void {
  settingsStore.set(loadSettings(appStorage()));
}
