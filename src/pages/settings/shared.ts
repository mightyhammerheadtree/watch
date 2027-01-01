import { settingsStore, updateSettings } from "../../stores/settings";
import type { Settings } from "../../lib/settings";

/** Shows a status line in the dialog header for a moment; errors in the danger colour. */
export type Flash = (message: string, isError?: boolean) => void;

export type SectionProps = { settings: Settings; flash: Flash };

type TextKey = "cloakTitle" | "cloakIcon" | "panicUrl" | "wispServer" | "pulsarServer" | "tmdbKey";

// The legacy text-field handler: save what was typed, show what was kept, and
// say so when sanitising threw the text away.
export function commitText(key: TextKey, typed: string, flash: Flash): string {
  updateSettings({ [key]: typed });
  const kept = settingsStore.get()[key];
  if (typed && kept !== typed) {
    flash(`that ${key === "wispServer" ? "isn't a ws:// or wss:// url" : "url isn't valid"}`, true);
  } else if (key === "wispServer") {
    flash("saved — reload to reconnect the proxy");
  } else {
    flash("saved");
  }
  return kept;
}

type SwitchKey =
  | "animations"
  | "glass"
  | "showGrid"
  | "cloakOnBlur"
  | "confirmLeave"
  | "disguiseText"
  | "legacyProxy"
  | "catchPopups"
  | "blockAds"
  | "musicIsland"
  | "holdTabs"
  | "christmasMode";

export function toggle(key: SwitchKey, flash: Flash, message = "saved"): void {
  updateSettings({ [key]: !settingsStore.get()[key] });
  flash(message);
}
