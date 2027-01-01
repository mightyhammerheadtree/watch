// Channel settings: name, topic, slowmode and category; permission overrides
// per role or member with allow / neutral / deny for each permission; delete.
import { useEffect, useMemo, useState } from "react";
import { ChannelType, LIMITS, Permission, PERMISSION_INFO, has, type Overwrite } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Select } from "../../../ui/Select";
import { TextField } from "../../../ui/TextField";
import { nameOf, roleColor } from "../common";
import {
  attempt,
  closeDialog,
  deleteChannel,
  deleteOverwrite,
  loadMembers,
  openDialog,
  openMenu,
  rolesOf,
  setOverwrite,
  updateChannel,
  useChannelPerms,
  useChat,
  useGuildPerms,
} from "../state";
import { confirmAction } from "./confirm";
import { Section, SettingsModal, type SettingsTab } from "./SettingsModal";

const SLOWMODE_LABEL = (s: number) => (s === 0 ? "Off" : s < 60 ? `${s}s` : s < 3600 ? `${s / 60}m` : `${s / 3600}h`);

export function ChannelSettings({ channelId, tab }: { channelId: number; tab?: string }) {
  const channel = useChat((s) => s.channels[channelId]);
  const [active, setActive] = useState(tab ?? "overview");
  useEffect(() => {
    if (!channel) closeDialog();
  }, [channel]);
  if (!channel || channel.guildId === null) return null;
  const isCategory = channel.type === ChannelType.CATEGORY;
  const tabs: SettingsTab[] = [
    { heading: `${isCategory || channel.type === ChannelType.VOICE ? "" : "# "}${channel.name}` },
    { id: "overview", label: "Overview" },
    { id: "permissions", label: "Permissions" },
    { heading: "" },
    {
      id: "delete",
      label: isCategory ? "Delete Category" : "Delete Channel",
      danger: true,
      onSelect: () =>
        void confirmAction({ title: isCategory ? "Delete Category" : "Delete Channel", body: `Delete ${channel.name}? This can't be undone.`, confirmLabel: "Delete" }).then(
          (ok) =>
            ok &&
            attempt(async () => {
              await deleteChannel(channelId);
              closeDialog();
            }),
        ),
    },
  ];
  return (
    <SettingsModal title={isCategory ? "Category Settings" : "Channel Settings"} tabs={tabs} active={active} onTab={setActive}>
      {active === "overview" ? <Overview channelId={channelId} /> : <Permissions channelId={channelId} />}
    </SettingsModal>
  );
}

function Overview({ channelId }: { channelId: number }) {
  const channel = useChat((s) => s.channels[channelId])!;
  const channels = useChat((s) => s.channels);
  const categories = useMemo(() => Object.values(channels).filter((c) => c.guildId === channel.guildId && c.type === ChannelType.CATEGORY), [channels, channel.guildId]);
  const [name, setName] = useState(channel.name);
  const [topic, setTopic] = useState(channel.topic);
  const isCategory = channel.type === ChannelType.CATEGORY;
  const textual = channel.type === ChannelType.TEXT || channel.type === ChannelType.ANNOUNCEMENT;
  const dirty = name !== channel.name || topic !== channel.topic;
  return (
    <>
      <h2 className="settings-modal-h">Overview</h2>
      <label className="chat-field">
        <span className="chat-field-label">{isCategory ? "Category name" : "Channel name"}</span>
        <TextField value={name} maxLength={LIMITS.channelName} onChange={(event) => setName(event.target.value)} />
      </label>
      {textual && (
        <label className="chat-field">
          <span className="chat-field-label">Channel topic</span>
          <textarea className="chat-textarea" value={topic} maxLength={LIMITS.channelTopic} rows={4} placeholder="Let everyone know how to use this channel!" onChange={(event) => setTopic(event.target.value)} />
        </label>
      )}
      {textual && (
        <Section title="Slowmode" description="Members can send one message per this interval. Moderators aren't limited.">
          <Select
            label="Slowmode"
            value={String(channel.rateLimit)}
            options={LIMITS.rateLimits.map((s) => ({ value: String(s), label: SLOWMODE_LABEL(s) }))}
            onChange={(value) => attempt(() => updateChannel(channelId, { rateLimit: Number(value) }), "saved")}
          />
        </Section>
      )}
      {!isCategory && (
        <Section title="Category">
          <Select
            label="Category"
            value={String(channel.parentId ?? 0)}
            options={[{ value: "0", label: "No category" }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]}
            onChange={(value) => attempt(() => updateChannel(channelId, { parentId: Number(value) || null }), "moved")}
          />
        </Section>
      )}
      {dirty && (
        <div className="settings-save-bar">
          <span>careful — you have unsaved changes!</span>
          <Button variant="plain" onClick={() => { setName(channel.name); setTopic(channel.topic); }}>Reset</Button>
          <Button variant="primary" onClick={() => attempt(() => updateChannel(channelId, { name: name.trim(), topic }), "saved")}>Save Changes</Button>
        </div>
      )}
    </>
  );
}

type Target = { id: number; type: "role" | "member" };

function Permissions({ channelId }: { channelId: number }) {
  const channel = useChat((s) => s.channels[channelId])!;
  const guildId = channel.guildId!;
  const roles = useChat((s) => rolesOf(s, guildId));
  const members = useChat((s) => s.members[guildId]);
  const users = useChat((s) => s.users);
  const perms = useChannelPerms(channelId);
  const guildPerms = useGuildPerms(guildId);
  const everyone = roles.find((r) => r.everyone)!;
  const [target, setTarget] = useState<Target>({ id: everyone.id, type: "role" });
  useEffect(() => {
    void loadMembers(guildId).catch(() => {});
  }, [guildId]);
  const existing = channel.overwrites.find((o) => o.id === target.id && o.type === target.type) ?? { id: target.id, type: target.type, allow: 0, deny: 0 };
  const listed: Target[] = [
    { id: everyone.id, type: "role" },
    ...channel.overwrites.filter((o) => !(o.type === "role" && o.id === everyone.id)).map((o) => ({ id: o.id, type: o.type })),
  ];
  if (!listed.some((t) => t.id === target.id && t.type === target.type)) listed.push(target);
  const label = (t: Target) => (t.type === "role" ? (roles.find((r) => r.id === t.id)?.name ?? "deleted role") : nameOf(users[t.id], members?.[t.id]));
  const canEdit = has(perms, Permission.MANAGE_ROLES);

  const set = (bit: number, state: "allow" | "neutral" | "deny") => {
    const next: Overwrite = {
      ...existing,
      allow: state === "allow" ? existing.allow | bit : existing.allow & ~bit,
      deny: state === "deny" ? existing.deny | bit : existing.deny & ~bit,
    };
    attempt(() => setOverwrite(channelId, next));
  };

  const canCreateRoles = has(guildPerms, Permission.MANAGE_ROLES);
  const addTarget = (event: React.MouseEvent) =>
    openMenu(event, [
      ...roles
        .filter((r) => !r.everyone && !channel.overwrites.some((o) => o.type === "role" && o.id === r.id))
        .map((r) => ({ label: `@${r.name}`, onSelect: () => setTarget({ id: r.id, type: "role" }) })),
      // Roles are made in Server Settings; this list only picks existing ones.
      ...(canCreateRoles ? [{ label: "Create a role…", icon: "plus" as const, onSelect: () => openDialog({ kind: "guildSettings", guildId, tab: "roles" }) }] : []),
      { separator: true as const },
      ...Object.values(members ?? {})
        .filter((m) => !channel.overwrites.some((o) => o.type === "member" && o.id === m.userId))
        .slice(0, 50)
        .map((m) => ({ label: nameOf(users[m.userId], m), icon: "user" as const, onSelect: () => setTarget({ id: m.userId, type: "member" }) })),
    ]);

  return (
    <div className="roles-layout">
      <div className="roles-list">
        <div className="roles-list-head">
          <h2 className="settings-modal-h">Roles / Members</h2>
          {canEdit && (
            <button type="button" className="category-add" aria-label="Add a role or member" onClick={addTarget}>
              <Icon name="plus" size={16} />
            </button>
          )}
        </div>
        {listed.map((t) => (
          <button
            key={`${t.type}${t.id}`}
            type="button"
            className={`role-row${t.id === target.id && t.type === target.type ? " is-active" : ""}`}
            onClick={() => setTarget(t)}
          >
            {t.type === "role" ? <span className="role-dot" style={{ background: roleColor(roles.find((r) => r.id === t.id)?.color ?? 0) ?? "var(--text-muted)" }} /> : <Icon name="user" size={14} />}
            {t.type === "role" && t.id === everyone.id ? "@everyone" : label(t)}
          </button>
        ))}
      </div>
      <div className="role-editor">
        <h2 className="settings-modal-h">Permissions for {target.type === "role" && target.id === everyone.id ? "@everyone" : label(target)}</h2>
        {!canEdit && <p className="chat-form-error">You need Manage Roles here to change these.</p>}
        <div className="perm-list">
          {PERMISSION_INFO.filter((p) => p.channel).map((p) => {
            const bit = Permission[p.name];
            const state = has(existing.allow, bit) ? "allow" : has(existing.deny, bit) ? "deny" : "neutral";
            return (
              <div key={p.name} className="chat-switch-row">
                <span>
                  <strong>{p.label}</strong>
                  <small>{p.description}</small>
                </span>
                <span className="tristate" role="radiogroup" aria-label={p.label}>
                  {(["deny", "neutral", "allow"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={state === option}
                      aria-label={option}
                      disabled={!canEdit}
                      className={`tristate-${option}${state === option ? " is-active" : ""}`}
                      onClick={() => set(bit, option)}
                    >
                      <Icon name={option === "deny" ? "x" : option === "allow" ? "check" : "slash"} size={14} />
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
        {canEdit && !(target.type === "role" && target.id === everyone.id) && channel.overwrites.some((o) => o.id === target.id && o.type === target.type) && (
          <Button
            size="sm"
            variant="plain"
            className="role-delete"
            onClick={() =>
              attempt(async () => {
                await deleteOverwrite(channelId, target.id, target.type);
                setTarget({ id: everyone.id, type: "role" });
              })
            }
          >
            Remove override
          </Button>
        )}
      </div>
    </div>
  );
}
