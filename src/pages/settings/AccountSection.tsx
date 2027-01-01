import { useEffect, useRef, useState, type ChangeEvent, type SubmitEvent } from "react";
import {
  downloadSave,
  formatBytes,
  listSaves,
  mediaUrl,
  prepareImage,
  refreshAccount,
  setImage,
  signIn,
  signOut,
  updateProfile,
  uploadSave,
  useAccount,
  type Profile,
  type SaveInfo,
} from "../../lib/account";
import { applySnapshot, SLOTS, takeSnapshot, type SlotId } from "../../lib/cloudsave";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { CommitField, SettingRow } from "./SettingRow";
import type { Flash, SectionProps } from "./shared";

const errorText = (error: unknown) => (error instanceof Error ? error.message : "something went wrong");

export function AccountSection({ flash }: SectionProps) {
  const account = useAccount();
  return account ? <SignedIn user={account.user} flash={flash} /> : <SignIn flash={flash} />;
}

function SignIn({ flash }: { flash: Flash }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  // Enter in a field submits with the first button, which signs in.
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const create = event.nativeEvent.submitter?.getAttribute("value") === "create";
    setBusy(true);
    try {
      await signIn(username, password, create);
      flash(create ? "account created" : "signed in");
    } catch (error) {
      flash(errorText(error), true);
      setBusy(false);
    }
  };

  return (
    <form className="account-signin" onSubmit={submit}>
      <p className="settings-row-desc">
        Sign in to get a profile and keep your game saves, bookmarks and settings in the cloud. Just a username and a
        password, no email.
      </p>
      <TextField
        className="settings-field"
        aria-label="Username"
        placeholder="Username"
        autoComplete="username"
        spellCheck={false}
        autoCapitalize="none"
        maxLength={20}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
      />
      <TextField
        className="settings-field"
        type="password"
        aria-label="Password"
        placeholder="Password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <div className="account-actions">
        <Button type="submit" variant="primary" value="signin" disabled={busy || !username || !password}>
          Sign in
        </Button>
        <Button type="submit" value="create" disabled={busy || !username || !password}>
          Create account
        </Button>
      </div>
    </form>
  );
}

function SignedIn({ user, flash }: { user: Profile; flash: Flash }) {
  const [busy, setBusy] = useState("");
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    refreshAccount().catch((error: unknown) => flash(errorText(error), true));
  }, []);

  const run = async (task: string, action: () => Promise<void>) => {
    setBusy(task);
    try {
      await action();
    } catch (error) {
      flash(errorText(error), true);
    } finally {
      setBusy("");
    }
  };

  const commit = (field: "displayName" | "bio", typed: string): string => {
    void run(field, async () => {
      await updateProfile({ [field]: typed });
      flash("saved");
    });
    return typed;
  };

  const upload = (kind: "avatar" | "banner") => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void run(kind, async () => {
      const [width, height] = kind === "avatar" ? [256, 256] : [1200, 400];
      await setImage(kind, await prepareImage(file, width, height));
      flash("saved");
    });
  };

  const remove = (kind: "avatar" | "banner") =>
    run(kind, async () => {
      await setImage(kind, null);
      flash("removed");
    });

  const avatar = mediaUrl(user.avatar);
  const banner = mediaUrl(user.banner);

  return (
    <>
      <div className="account-card">
        <button
          type="button"
          className="account-banner"
          style={banner ? { backgroundImage: `url("${banner}")` } : undefined}
          aria-label="Change banner"
          onClick={() => bannerInput.current?.click()}
        />
        <div className="account-card-body">
          <button type="button" className="account-avatar" aria-label="Change profile picture" onClick={() => avatarInput.current?.click()}>
            {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{(user.displayName || user.username).slice(0, 1).toUpperCase()}</span>}
          </button>
          <p className="account-name">{user.displayName || user.username}</p>
          <p className="account-handle">@{user.username}</p>
          {user.bio && <p className="account-bio">{user.bio}</p>}
        </div>
      </div>
      <input ref={avatarInput} type="file" accept="image/*" hidden onChange={upload("avatar")} />
      <input ref={bannerInput} type="file" accept="image/*" hidden onChange={upload("banner")} />

      <SettingRow label="Display name" htmlFor="account-display-name" description="Shown above your username.">
        <CommitField
          id="account-display-name"
          className="settings-field"
          value={user.displayName}
          maxLength={32}
          autoComplete="off"
          onCommit={(typed) => commit("displayName", typed)}
        />
      </SettingRow>
      <SettingRow label="Bio" htmlFor="account-bio" description="A few words about you, up to 300 characters." stacked>
        <BioField value={user.bio} onCommit={(typed) => commit("bio", typed)} />
      </SettingRow>
      <SettingRow label="Profile picture" description="Cropped to a square.">
        <button type="button" className="settings-keycap settings-upload sl squish" disabled={busy === "avatar"} onClick={() => avatarInput.current?.click()}>
          Upload
        </button>
        {user.avatar && (
          <Button size="sm" variant="plain" disabled={busy === "avatar"} onClick={() => void remove("avatar")}>
            Remove
          </Button>
        )}
      </SettingRow>
      <SettingRow label="Banner" description="Cropped to a wide 3:1 strip.">
        <button type="button" className="settings-keycap settings-upload sl squish" disabled={busy === "banner"} onClick={() => bannerInput.current?.click()}>
          Upload
        </button>
        {user.banner && (
          <Button size="sm" variant="plain" disabled={busy === "banner"} onClick={() => void remove("banner")}>
            Remove
          </Button>
        )}
      </SettingRow>

      <CloudSaves flash={flash} />

      <SettingRow label="Sign out" description="Your profile and cloud saves stay on the server.">
        <Button onClick={signOut}>Sign out</Button>
      </SettingRow>
    </>
  );
}

// Commits on blur, like CommitField, but keeps line breaks.
function BioField({ value, onCommit }: { value: string; onCommit: (typed: string) => string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      id="account-bio"
      className="account-bio-field"
      rows={3}
      maxLength={300}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft.trim() !== value) setDraft(onCommit(draft.trim()));
      }}
    />
  );
}

function CloudSaves({ flash }: { flash: Flash }) {
  const [saves, setSaves] = useState<Record<string, SaveInfo>>({});
  const [busy, setBusy] = useState<SlotId | null>(null);

  useEffect(() => {
    listSaves()
      .then((list) => setSaves(Object.fromEntries(list.map((save) => [save.key, save]))))
      .catch((error: unknown) => flash(errorText(error), true));
  }, []);

  const save = async (slot: SlotId) => {
    setBusy(slot);
    try {
      const info = await uploadSave(slot, await takeSnapshot(slot));
      setSaves((current) => ({ ...current, [slot]: info }));
      flash("saved to the cloud");
    } catch (error) {
      flash(errorText(error), true);
    } finally {
      setBusy(null);
    }
  };

  const load = async (slot: SlotId, label: string) => {
    if (!confirm(`Replace this device's ${label.toLowerCase()} data with your cloud save? The page reloads afterwards.`)) return;
    setBusy(slot);
    try {
      await applySnapshot(slot, await downloadSave(slot), () => flash("close any open game to finish loading", true));
      flash("loaded — reloading");
      location.reload();
    } catch (error) {
      flash(errorText(error), true);
      setBusy(null);
    }
  };

  return (
    <>
      <h3 className="account-heading">Cloud saves</h3>
      {SLOTS.map(({ id, label, description }) => {
        const info = saves[id];
        const when = info
          ? `Saved ${new Date(info.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, ${formatBytes(info.size)}.`
          : "Not saved yet.";
        return (
          <SettingRow key={id} label={label} description={`${description} ${when}`}>
            <Button size="sm" disabled={busy !== null} onClick={() => void save(id)}>
              {busy === id ? "Working…" : "Save"}
            </Button>
            <Button size="sm" variant="plain" disabled={busy !== null || !info} onClick={() => void load(id, label)}>
              Load
            </Button>
          </SettingRow>
        );
      })}
    </>
  );
}
