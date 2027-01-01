import { useRef, useState, type ChangeEvent } from "react";
import { clearUpload, saveUpload } from "../../lib/background";
import {
  APPEARANCES, BACKGROUND_DIM_MAX, BACKGROUND_UPLOAD, CUSTOM_FONT, CUSTOM_FONT_MAX, CUSTOM_THEME, FONTS, THEMES, UI_SCALES,
  customFontFamily, sanitizeSettings, type Theme,
} from "../../lib/settings";
import { updateSettings } from "../../stores/settings";
import { inkOn } from "../../ui/color";
import { Icon } from "../../ui/Icon";
import { IconButton } from "../../ui/IconButton";
import { Range } from "../../ui/Range";
import { Segmented } from "../../ui/Segmented";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import { CommitField, SettingRow } from "./SettingRow";
import { toggle, type SectionProps } from "./shared";

const APPEARANCE_OPTIONS = APPEARANCES.map((entry) => ({ value: entry.id, label: entry.label }));
const FONT_OPTIONS = [...FONTS.map((font) => ({ value: font.id, label: font.label })), { value: CUSTOM_FONT, label: "Custom" }];
const SCALE_OPTIONS = UI_SCALES.map((scale) => ({ value: scale.id, label: scale.label }));

export function AppearanceSection({ settings, flash }: SectionProps) {
  const colour = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  // Bumped by the remove button so it empties the link box even mid-typing.
  const [cleared, setCleared] = useState(0);
  const custom: Theme = { id: CUSTOM_THEME, label: "Custom", swatch: [settings.accentColor, settings.accentColor] };
  const usingUpload = settings.background === BACKGROUND_UPLOAD;

  function pickTheme(theme: Theme) {
    updateSettings({ theme: theme.id });
    if (theme !== custom) return;
    // This is a click, so the browser lets the colour picker open.
    const input = colour.current;
    if (!input) return;
    if (input.showPicker) input.showPicker();
    else input.click();
  }

  function setCustomFont(typed: string): string {
    if (!typed) return ""; // nothing to load yet: the default font stays
    const name = customFontFamily(typed);
    if (!name) {
      flash("letters, numbers and spaces only", true);
      return typed;
    }
    updateSettings({ customFont: name });
    flash("font applied");
    return name;
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = ""; // so picking the same file again still fires
    if (!picked) return;
    try {
      await saveUpload(picked);
    } catch (error) {
      flash((error instanceof Error && error.message) || "could not save that image", true);
      return;
    }
    updateSettings({ background: BACKGROUND_UPLOAD });
    flash("background set");
  }

  function setBackgroundUrl(typed: string): string {
    if (!typed) return ""; // an empty box is not "remove": the x button is
    // Checked before saving, so a bad link does not wipe the background in use.
    if (sanitizeSettings({ background: typed }).background !== typed || typed === BACKGROUND_UPLOAD) {
      flash("that link isn't valid", true);
      return typed;
    }
    updateSettings({ background: typed });
    void clearUpload();
    flash("background set");
    return typed;
  }

  return (
    <>
      <SettingRow label="Appearance" description="Light, dark, or follow your device.">
        <Segmented
          label="Appearance"
          value={settings.appearance}
          options={APPEARANCE_OPTIONS}
          onChange={(appearance) => {
            updateSettings({ appearance });
            flash("saved");
          }}
        />
      </SettingRow>

      <SettingRow stacked label="Accent" description="The color used for selected and active items. Applies instantly.">
        <div className="settings-themes">
          {[...THEMES, custom].map((theme) => {
            const active = theme.id === settings.theme;
            return (
              <button
                key={theme.id}
                type="button"
                className={`settings-accent sl squish${active ? " is-active" : ""}`}
                aria-pressed={active}
                title={theme.label}
                onClick={() => pickTheme(theme)}
              >
                <span
                  className="settings-accent-dot"
                  style={{
                    "--swatch-dark": theme.swatch[0],
                    "--swatch-light": theme.swatch[1],
                    "--swatch-ink-dark": inkOn(theme.swatch[0]),
                    "--swatch-ink-light": inkOn(theme.swatch[1]),
                  } as React.CSSProperties}
                >
                  <Icon name="check" className="settings-accent-check" />
                </span>
                <span className="settings-accent-label">{theme.label}</span>
              </button>
            );
          })}
        </div>
        {/* Fires for every colour the picker passes over, so the accent follows live. */}
        <input
          ref={colour}
          className="settings-color"
          type="color"
          tabIndex={-1}
          aria-label="Custom accent colour"
          value={settings.accentColor}
          onChange={(event) => updateSettings({ theme: CUSTOM_THEME, accentColor: event.target.value })}
        />
      </SettingRow>

      <SettingRow label="Font" description="Loaded the first time you pick it.">
        <Select
          id="setting-font"
          className="settings-select"
          label="Font"
          value={settings.font}
          options={FONT_OPTIONS}
          onChange={(font) => {
            updateSettings({ font });
            flash(font === CUSTOM_FONT && !settings.customFont ? "type a Google Fonts name below" : "font applied");
          }}
        />
      </SettingRow>

      {settings.font === CUSTOM_FONT && (
        <SettingRow
          label="Custom font"
          htmlFor="setting-custom-font"
          description="Any family from Google Fonts, by name. One it can't find falls back to the default font."
        >
          <CommitField
            id="setting-custom-font"
            className="settings-field"
            value={settings.customFont}
            placeholder="Space Grotesk"
            maxLength={CUSTOM_FONT_MAX}
            spellCheck={false}
            autoComplete="off"
            onCommit={setCustomFont}
          />
        </SettingRow>
      )}

      <SettingRow label="Interface size" description="Scale text and controls up or down together.">
        <Select
          id="setting-ui-scale"
          className="settings-select"
          label="Interface size"
          value={settings.uiScale}
          options={SCALE_OPTIONS}
          onChange={(uiScale) => {
            updateSettings({ uiScale });
            flash("saved");
          }}
        />
      </SettingRow>

      <SettingRow label="Animations" description="Motion when menus, tabs and pages open.">
        <Switch label="Animations" checked={settings.animations} onChange={() => toggle("animations", flash)} />
      </SettingRow>

      <SettingRow label="Glass" description="Frosted, see-through panels, buttons and menus. Looks best over a background.">
        <Switch label="Glass" checked={settings.glass} onChange={() => toggle("glass", flash)} />
      </SettingRow>

      <SettingRow
        stacked
        label="Background"
        description="Your own image behind the homepage. Upload one or paste a link; uploads stay on this device."
        controlClassName="settings-background"
      >
        <button type="button" className="settings-keycap settings-upload sl squish" onClick={() => file.current?.click()}>
          Upload image
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={upload} />
        <CommitField
          key={cleared}
          id="setting-background-url"
          className="settings-field"
          aria-label="Background image link"
          value={usingUpload ? "" : settings.background}
          placeholder={usingUpload ? "using your upload" : "https://.../image.jpg"}
          spellCheck={false}
          autoComplete="off"
          onCommit={setBackgroundUrl}
        />
        <IconButton
          icon="x"
          label="Remove background"
          iconSize={16}
          onClick={() => {
            updateSettings({ background: "" });
            void clearUpload();
            setCleared((count) => count + 1);
            flash("background removed");
          }}
        />
      </SettingRow>

      <SettingRow label="Background dim" htmlFor="setting-background-dim" description="Darken or lighten the image so text stays readable.">
        <Range
          id="setting-background-dim"
          min={0}
          max={BACKGROUND_DIM_MAX}
          step={5}
          value={settings.backgroundDim}
          onChange={(event) => updateSettings({ backgroundDim: Number(event.target.value) })}
        />
      </SettingRow>

      <SettingRow label="Background grid" description="The faint grid pattern behind the homepage.">
        <Switch label="Background grid" checked={settings.showGrid} onChange={() => toggle("showGrid", flash)} />
      </SettingRow>

      <SettingRow label="Christmas mode" description="Light snowfall over the app and a Santa hat on the logo.">
        <Switch label="Christmas mode" checked={settings.christmasMode} onChange={() => toggle("christmasMode", flash)} />
      </SettingRow>

    </>
  );
}
