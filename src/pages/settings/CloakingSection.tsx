import { useEffect, useState } from "react";
import { CLOAK_PRESETS, LAUNCH_MODES, findCloakPreset } from "../../lib/settings";
import { settingsStore, updateSettings } from "../../stores/settings";
import { launch } from "../../app/useDocumentBehaviours";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import { CommitField, SettingRow } from "./SettingRow";
import { commitText, toggle, type SectionProps } from "./shared";

const PRESET_OPTIONS = [{ value: "", label: "Custom" }, ...CLOAK_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))];
const LAUNCH_OPTIONS = LAUNCH_MODES.map((mode) => ({ value: mode.id, label: mode.label }));

export function CloakingSection({ settings, flash }: SectionProps) {
  const matched = findCloakPreset(settings.cloakTitle, settings.cloakIcon);
  // Picking "Custom" changes nothing but the menu, which shows it until the
  // title or icon change again (as the legacy select did).
  const [customPicked, setCustomPicked] = useState(false);
  useEffect(() => setCustomPicked(false), [settings.cloakTitle, settings.cloakIcon]);

  return (
    <>
      <SettingRow label="Preset" description="Fills in the title and icon below in one click.">
        <Select
          id="setting-cloak-preset"
          className="settings-select"
          label="Preset"
          value={customPicked ? "" : matched}
          options={PRESET_OPTIONS}
          onChange={(id) => {
            const preset = CLOAK_PRESETS.find((entry) => entry.id === id);
            if (!preset) {
              setCustomPicked(true);
              return;
            }
            updateSettings({ cloakTitle: preset.title, cloakIcon: preset.icon });
            flash(`disguised as ${preset.label}`);
          }}
        />
      </SettingRow>

      <SettingRow label="Tab title" htmlFor="setting-cloak-title" description={'Shown instead of "breeze". Blank keeps it.'}>
        <CommitField
          id="setting-cloak-title"
          className="settings-field"
          value={settings.cloakTitle}
          placeholder="Google Docs"
          spellCheck={false}
          autoComplete="off"
          onCommit={(typed) => commitText("cloakTitle", typed, flash)}
        />
      </SettingRow>

      <SettingRow label="Tab icon" htmlFor="setting-cloak-icon" description="An image url to use as the tab's icon.">
        <CommitField
          id="setting-cloak-icon"
          className="settings-field"
          value={settings.cloakIcon}
          placeholder="https://.../favicon.ico"
          spellCheck={false}
          autoComplete="off"
          onCommit={(typed) => commitText("cloakIcon", typed, flash)}
        />
      </SettingRow>

      <SettingRow
        label="Launch mode"
        description="Reopen breeze inside an about:blank or blob tab so its real address never reaches your history. Needs popups allowed, and launches on your first click each visit."
      >
        <Select
          id="setting-launch-mode"
          className="settings-select"
          label="Launch mode"
          value={settings.launchMode}
          options={LAUNCH_OPTIONS}
          onChange={(launchMode) => {
            updateSettings({ launchMode });
            const next = settingsStore.get();
            if (next.launchMode !== "off") {
              // This change came from a click or key press, so a popup is allowed.
              if (!launch(next)) flash("popup blocked — allow popups for this site", true);
              return;
            }
            flash("saved");
          }}
        />
      </SettingRow>

      <SettingRow label="Disguise when away" description="Only disguise while you are on another tab.">
        <Switch label="Disguise when away" checked={settings.cloakOnBlur} onChange={() => toggle("cloakOnBlur", flash)} />
      </SettingRow>

      <SettingRow label="Confirm before leaving" description="Ask before the tab closes or navigates away.">
        <Switch label="Confirm before leaving" checked={settings.confirmLeave} onChange={() => toggle("confirmLeave", flash)} />
      </SettingRow>

      <SettingRow label="Disguise text" description="Swaps letters for lookalikes so extensions scanning the page can't match words.">
        <Switch label="Disguise text" checked={settings.disguiseText} onChange={() => toggle("disguiseText", flash)} />
      </SettingRow>
    </>
  );
}
