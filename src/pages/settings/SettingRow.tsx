import { useEffect, useRef, useState, type ReactNode } from "react";
import { TextField, type TextFieldProps } from "../../ui/TextField";

type SettingRowProps = {
  label: string;
  description: string;
  /** Makes the label a <label> for this control id. */
  htmlFor?: string;
  /** For a control too wide to sit beside its label (accent picker, background). */
  stacked?: boolean;
  controlClassName?: string;
  children: ReactNode;
};

// A legacy settings row: label and explanation on the left, the control on
// the right.
export function SettingRow({ label, description, htmlFor, stacked, controlClassName, children }: SettingRowProps) {
  return (
    <div className={`settings-row${stacked ? " is-stacked" : ""}`}>
      <div className="settings-row-text">
        {htmlFor ? (
          <label className="settings-row-label" htmlFor={htmlFor}>{label}</label>
        ) : (
          <span className="settings-row-label">{label}</span>
        )}
        <p className="settings-row-desc">{description}</p>
      </div>
      <div className={["settings-row-control", controlClassName ?? ""].filter(Boolean).join(" ")}>{children}</div>
    </div>
  );
}

type CommitFieldProps = Omit<TextFieldProps, "value" | "defaultValue" | "onChange" | "onBlur" | "onFocus"> & {
  value: string;
  /** Called with the trimmed text; returns what the field should show afterwards. */
  onCommit: (typed: string) => string;
};

// Text fields commit on change (blur or Enter), not per keystroke, so a
// half-typed url is not rejected and wiped out from under you.
export function CommitField({ value, onCommit, onKeyDown, ...rest }: CommitFieldProps) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);
  const atFocus = useRef(value);

  const latest = useRef({ draft, onCommit });
  latest.current = { draft, onCommit };

  // Follow the saved value (another control, another tab) unless you are typing.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  // Closing settings or switching section mid-edit still commits, as hiding
  // a focused legacy input fired its change event.
  useEffect(
    () => () => {
      const { draft: typed, onCommit: commit } = latest.current;
      if (focused.current && typed !== atFocus.current) commit(typed.trim());
    },
    [],
  );

  return (
    <TextField
      {...rest}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={() => {
        focused.current = true;
        atFocus.current = draft;
      }}
      onBlur={() => {
        focused.current = false;
        // Like the native change event: only when the text changed.
        if (draft !== atFocus.current) setDraft(onCommit(draft.trim()));
        else setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        onKeyDown?.(event);
      }}
    />
  );
}
