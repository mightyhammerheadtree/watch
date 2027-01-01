// "Are you sure?" and one-line prompts for the shell's destructive or naming
// actions (leave server, delete channel, rename, ban). One request at a time;
// a new one answers the previous with "cancel".
import { useEffect, useState, type FormEvent } from "react";
import { createStore } from "../../../stores/createStore";
import { Button } from "../../../ui/Button";
import { Dialog } from "../../../ui/Dialog";
import { SwitchRow } from "../common";
import { TextField } from "../../../ui/TextField";

export type Check = { key: string; label: string; checked?: boolean; hint?: string };
type Answer = { text: string; checks: Record<string, boolean> };

type Request = {
  title: string;
  body?: string;
  confirmLabel: string;
  danger: boolean;
  /** A notice to acknowledge, not a choice: only the confirm button shows. */
  notice?: boolean;
  /** Present for a prompt: the field's label and starting value. */
  input?: { label: string; value: string; maxLength?: number };
  /** Switches under the field (ban: "also ban their devices"). */
  checks?: Check[];
  resolve: (answer: Answer | null) => void;
};

const store = createStore<Request | null>(null);

function ask(request: Omit<Request, "resolve">): Promise<Answer | null> {
  store.get()?.resolve(null);
  return new Promise((resolve) => store.set({ ...request, resolve }));
}

export async function confirmAction(opts: { title: string; body?: string; confirmLabel: string; danger?: boolean; notice?: boolean }): Promise<boolean> {
  return (await ask({ ...opts, danger: opts.danger ?? true })) !== null;
}

export async function promptText(opts: { title: string; body?: string; label: string; value?: string; confirmLabel?: string; maxLength?: number }): Promise<string | null> {
  return (await promptForm(opts))?.text ?? null;
}

/** A prompt with switches; resolves with the text and each switch, or null when cancelled. */
export function promptForm(opts: { title: string; body?: string; label: string; value?: string; confirmLabel?: string; maxLength?: number; checks?: Check[]; danger?: boolean }): Promise<Answer | null> {
  return ask({
    title: opts.title,
    body: opts.body,
    confirmLabel: opts.confirmLabel ?? "Save",
    danger: opts.danger ?? false,
    input: { label: opts.label, value: opts.value ?? "", maxLength: opts.maxLength },
    checks: opts.checks,
  });
}

export function ConfirmHost() {
  const request = store.use((s) => s);
  const [value, setValue] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setValue(request?.input?.value ?? "");
    setChecks(Object.fromEntries((request?.checks ?? []).map((c) => [c.key, c.checked ?? false])));
  }, [request]);

  const answer = (result: Answer | null) => {
    if (!request) return;
    store.set(null);
    request.resolve(result);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    answer({ text: request?.input ? value.trim() : "", checks });
  };

  return (
    <Dialog open={request !== null} onClose={() => answer(null)} title={request?.title ?? ""} width={440}>
      <form className="chat-confirm" onSubmit={submit}>
        {request?.body && <p className="chat-confirm-body">{request.body}</p>}
        {request?.input && (
          <label className="chat-field">
            <span className="chat-field-label">{request.input.label}</span>
            <TextField value={value} maxLength={request.input.maxLength} onChange={(e) => setValue(e.target.value)} />
          </label>
        )}
        {request?.checks?.map((check) => (
          <SwitchRow key={check.key} label={check.label} hint={check.hint} checked={checks[check.key] ?? false} onChange={(on) => setChecks((current) => ({ ...current, [check.key]: on }))} />
        ))}
        <div className="chat-dialog-actions">
          {!request?.notice && <Button variant="plain" onClick={() => answer(null)}>Cancel</Button>}
          <Button type="submit" variant="primary" className={request?.danger ? "chat-danger-btn" : undefined}>
            {request?.confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
