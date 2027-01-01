import { useEffect, useState } from "react";
import { formatKeyCombo } from "../../lib/settings";
import { updateSettings } from "../../stores/settings";
import { setPanicRecording } from "../../app/useDocumentBehaviours";
import { IconButton } from "../../ui/IconButton";
import { CommitField, SettingRow } from "./SettingRow";
import { commitText, type SectionProps } from "./shared";

export function PanicSection({ settings, flash }: SectionProps) {
  const [recording, setRecording] = useState(false);

  // While recording, every key press is the new panic key (Esc cancels). It
  // listens on window in the capture phase, ahead of the panic key itself and
  // of the dialog, so Esc here does not also close settings.
  useEffect(() => {
    if (!recording) return;
    setPanicRecording(true);
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(false);
        return;
      }
      const combo = formatKeyCombo(event);
      if (!combo) return; // still holding modifiers
      setRecording(false);
      updateSettings({ panicKey: combo });
      flash(`panic key set to ${combo}`);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      setPanicRecording(false);
    };
  }, [recording, flash]);

  const empty = !settings.panicKey && !recording;
  return (
    <>
      <SettingRow
        label="Panic key"
        description="Sends you somewhere safe instantly, even from inside a site or game. Esc cancels recording."
      >
        <button
          type="button"
          id="setting-panic-key"
          className={["settings-keycap", "sl", "squish", recording ? "is-recording" : "", empty ? "is-empty" : ""].filter(Boolean).join(" ")}
          aria-label={recording ? "Recording panic key, press a key" : `Panic key: ${settings.panicKey || "not set"}`}
          onClick={() => setRecording((on) => !on)}
        >
          {recording ? "press a key..." : settings.panicKey || "not set"}
        </button>
        <IconButton
          icon="x"
          label="Clear panic key"
          iconSize={16}
          onClick={() => {
            setRecording(false);
            updateSettings({ panicKey: "" });
            flash("panic key cleared");
          }}
        />
      </SettingRow>

      <SettingRow label="Panic url" htmlFor="setting-panic-url" description="Where the panic key sends you.">
        <CommitField
          id="setting-panic-url"
          className="settings-field"
          value={settings.panicUrl}
          spellCheck={false}
          autoComplete="off"
          onCommit={(typed) => commitText("panicUrl", typed, flash)}
        />
      </SettingRow>
    </>
  );
}
