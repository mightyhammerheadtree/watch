import { SEARCH_ENGINE_NAMES } from "../../lib/settings";
import { updateSettings } from "../../stores/settings";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import { SettingRow } from "./SettingRow";
import { toggle, type SectionProps } from "./shared";

const ENGINES = SEARCH_ENGINE_NAMES.map((name) => ({ value: name, label: name }));

export function GeneralSection({ settings, flash }: SectionProps) {
  return (
    <>
      <SettingRow label="Search engine" description="Where homepage and address bar searches are sent.">
        <Select
          id="setting-engine"
          className="settings-select"
          label="Search engine"
          value={settings.searchEngine}
          options={ENGINES}
          onChange={(searchEngine) => {
            updateSettings({ searchEngine });
            flash("saved");
          }}
        />
      </SettingRow>

      <SettingRow label="Music player" description="Play, pause and skip from the island, the browser toolbar and the game player while music is queued.">
        <Switch label="Music player" checked={settings.musicIsland} onChange={() => toggle("musicIsland", flash)} />
      </SettingRow>
    </>
  );
}
