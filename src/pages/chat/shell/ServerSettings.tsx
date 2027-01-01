// Server Settings: overview, roles (with permissions and drag ordering),
// emoji, the moderation sections (Moderation.tsx), invites, bans, and
// deleting the server.
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { navigate } from "../../../app/router";
import { prepareImage } from "../../../lib/account";
import { ChannelType, LIMITS, Permission, PERMISSION_INFO, has, topRolePosition, type Ban, type Emoji, type Invite, type Role } from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { IconButton } from "../../../ui/IconButton";
import { Select } from "../../../ui/Select";
import { Switch } from "../../../ui/Switch";
import { TextField } from "../../../ui/TextField";
import { apiUrl, Avatar, nameOf, roleColor } from "../common";
import {
  attempt,
  closeDialog,
  createEmoji,
  createRole,
  deleteEmoji,
  deleteGuild,
  deleteInvite,
  deleteRole,
  fetchBans,
  fetchGuildInvites,
  guildPerms,
  loadMembers,
  memberOf,
  renameEmoji,
  reorderRoles,
  rolesOf,
  setGuildIcon,
  unbanMember,
  updateGuild,
  updateMember,
  updateRole,
  useChat,
  useGuildPerms,
} from "../state";
import { confirmAction, promptText } from "./confirm";
import { inviteLink } from "./Dialogs";
import { Section, SettingsModal, type SettingsTab } from "./SettingsModal";
import { AuditLog, AutoMod, Members, Reports } from "./Moderation";

export function ServerSettings({ guildId, tab }: { guildId: number; tab?: string }) {
  const guild = useChat((s) => s.guilds[guildId]);
  const perms = useGuildPerms(guildId);
  const isOwner = useChat((s) => s.guilds[guildId]?.ownerId === s.me?.id);
  const [active, setActive] = useState(tab ?? "overview");
  useEffect(() => {
    if (!guild) closeDialog();
  }, [guild]);
  if (!guild) return null;
  const tabs: SettingsTab[] = [{ heading: guild.name }];
  if (has(perms, Permission.MANAGE_GUILD)) tabs.push({ id: "overview", label: "Overview" });
  if (has(perms, Permission.MANAGE_ROLES)) tabs.push({ id: "roles", label: "Roles" });
  if (has(perms, Permission.MANAGE_EMOJIS)) tabs.push({ id: "emoji", label: "Emoji" });
  tabs.push({ heading: "Moderation" });
  if (has(perms, Permission.MANAGE_MESSAGES)) tabs.push({ id: "reports", label: "Reports" });
  tabs.push({ id: "members", label: "Members" });
  if (has(perms, Permission.MANAGE_GUILD)) tabs.push({ id: "automod", label: "AutoMod" });
  if (has(perms, Permission.VIEW_AUDIT_LOG)) tabs.push({ id: "audit", label: "Audit Log" });
  if (has(perms, Permission.BAN_MEMBERS)) tabs.push({ id: "bans", label: "Bans" });
  if (has(perms, Permission.MANAGE_GUILD)) tabs.push({ id: "invites", label: "Invites" });
  if (isOwner) {
    tabs.push({ heading: "" });
    tabs.push({
      id: "delete",
      label: "Delete Server",
      danger: true,
      onSelect: () =>
        void promptText({
          title: `Delete '${guild.name}'`,
          body: "This can't be undone: every channel, message and file goes with it. Type the server name to confirm.",
          label: "Server name",
          confirmLabel: "Delete Server",
        }).then(
          (typed) =>
            typed === guild.name &&
            attempt(async () => {
              await deleteGuild(guildId);
              closeDialog();
              navigate({ name: "chat" });
            }),
        ),
    });
  }
  const available = tabs.filter((t) => "id" in t).map((t) => (t as { id: string }).id);
  const current = available.includes(active) ? active : (available[0] ?? "members");
  return (
    <SettingsModal title="Server Settings" tabs={tabs} active={current} onTab={setActive}>
      {current === "overview" && <Overview guildId={guildId} />}
      {current === "roles" && <Roles guildId={guildId} />}
      {current === "emoji" && <Emojis guildId={guildId} />}
      {current === "members" && <Members guildId={guildId} />}
      {current === "reports" && <Reports guildId={guildId} />}
      {current === "automod" && <AutoMod guildId={guildId} />}
      {current === "audit" && <AuditLog guildId={guildId} />}
      {current === "invites" && <Invites guildId={guildId} />}
      {current === "bans" && <Bans guildId={guildId} />}
    </SettingsModal>
  );
}

function Overview({ guildId }: { guildId: number }) {
  const guild = useChat((s) => s.guilds[guildId])!;
  const channels = useChat((s) => s.channels);
  const isOwner = useChat((s) => guild.ownerId === s.me?.id);
  const [name, setName] = useState(guild.name);
  const [description, setDescription] = useState(guild.description);
  const file = useRef<HTMLInputElement>(null);
  const textChannels = Object.values(channels).filter((c) => c.guildId === guildId && c.type === ChannelType.TEXT);
  const dirty = name !== guild.name || description !== guild.description;
  return (
    <>
      <h2 className="settings-modal-h">Server Overview</h2>
      <div className="overview-top">
        <button type="button" className="chat-icon-upload is-large" onClick={() => file.current?.click()} aria-label="Change server icon">
          {guild.icon ? <img src={apiUrl(guild.icon)} alt="" /> : <><Icon name="image" size={28} /><span>upload</span></>}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (picked) attempt(async () => setGuildIcon(guildId, await prepareImage(picked, 256, 256)), "icon updated");
          }}
        />
        <div className="overview-fields">
          <label className="chat-field">
            <span className="chat-field-label">Server name</span>
            <TextField value={name} maxLength={LIMITS.guildName} onChange={(event) => setName(event.target.value)} />
          </label>
          {guild.icon && (
            <Button size="sm" variant="plain" onClick={() => attempt(() => setGuildIcon(guildId, null))}>
              Remove icon
            </Button>
          )}
        </div>
      </div>
      <label className="chat-field">
        <span className="chat-field-label">Description</span>
        <textarea className="chat-textarea" value={description} maxLength={300} rows={3} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <Section title="System messages channel" description="Where we post a welcome when someone joins.">
        <Select
          label="System messages channel"
          value={String(guild.systemChannelId ?? 0)}
          options={[{ value: "0", label: "No system messages" }, ...textChannels.map((c) => ({ value: String(c.id), label: `#${c.name}` }))]}
          onChange={(value) => attempt(() => updateGuild(guildId, { systemChannelId: Number(value) || null }), "saved")}
        />
      </Section>
      {isOwner && <TransferOwnership guildId={guildId} />}
      {dirty && (
        <div className="settings-save-bar">
          <span>careful — you have unsaved changes!</span>
          <Button variant="plain" onClick={() => { setName(guild.name); setDescription(guild.description); }}>Reset</Button>
          <Button variant="primary" onClick={() => attempt(() => updateGuild(guildId, { name: name.trim(), description }), "saved")}>Save Changes</Button>
        </div>
      )}
    </>
  );
}

function TransferOwnership({ guildId }: { guildId: number }) {
  const members = useChat((s) => s.members[guildId]);
  const users = useChat((s) => s.users);
  const meId = useChat((s) => s.me?.id);
  useEffect(() => {
    void loadMembers(guildId).catch(() => {});
  }, [guildId]);
  const options = Object.values(members ?? {})
    .filter((m) => m.userId !== meId)
    .map((m) => ({ value: String(m.userId), label: `${nameOf(users[m.userId], m)} (${users[m.userId]?.username ?? "?"})` }));
  const [target, setTarget] = useState("");
  return (
    <Section title="Transfer ownership" description="Give the server to another member. You keep your roles but lose owner powers.">
      <div className="inline-row">
        <Select label="New owner" value={target} options={[{ value: "", label: "Pick a member" }, ...options]} onChange={setTarget} />
        <Button
          disabled={!target}
          onClick={() =>
            void confirmAction({ title: "Transfer Ownership", body: "This can't be undone by you. Continue?", confirmLabel: "Transfer" }).then(
              (ok) => ok && attempt(() => updateGuild(guildId, { ownerId: Number(target) }), "ownership transferred"),
            )
          }
        >
          Transfer
        </Button>
      </div>
    </Section>
  );
}

// ---- roles ----

function Roles({ guildId }: { guildId: number }) {
  const roles = useChat((s) => rolesOf(s, guildId));
  const myTop = useChat((s) => {
    const guild = s.guilds[guildId]!;
    const me = s.me ? memberOf(s, guildId, s.me.id) : undefined;
    return !me ? 0 : guild.ownerId === me.userId ? Number.MAX_SAFE_INTEGER : topRolePosition(guild, rolesOf(s, guildId), me);
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const role = roles.find((r) => r.id === selected) ?? null;
  const ordered = roles.filter((r) => !r.everyone);
  const everyone = roles.find((r) => r.everyone);

  const drop = (targetIndex: number) => (event: DragEvent) => {
    event.preventDefault();
    if (dragging === null) return;
    const order = ordered.map((r) => r.id).filter((id) => id !== dragging);
    order.splice(targetIndex, 0, dragging);
    setDragging(null);
    attempt(() => reorderRoles(guildId, order));
  };

  return (
    <div className="roles-layout">
      <div className="roles-list">
        <div className="roles-list-head">
          <h2 className="settings-modal-h">Roles</h2>
          <IconButton
            icon="plus"
            label="Create role"
            size="sm"
            onClick={() =>
              attempt(async () => {
                const created = await createRole(guildId, { name: "new role" });
                setSelected(created.id);
              })
            }
          />
        </div>
        <p className="settings-modal-desc">Drag to reorder. Members show in the colour of their highest coloured role.</p>
        {ordered.map((r, index) => (
          <button
            key={r.id}
            type="button"
            draggable={r.position < myTop}
            className={`role-row${r.id === selected ? " is-active" : ""}`}
            onClick={() => setSelected(r.id)}
            onDragStart={() => setDragging(r.id)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={drop(index)}
          >
            <span className="role-dot" style={{ background: roleColor(r.color) ?? "var(--text-muted)" }} />
            {r.name}
            {r.position >= myTop && <Icon name="lock" size={12} />}
          </button>
        ))}
        {everyone && (
          <button type="button" className={`role-row${everyone.id === selected ? " is-active" : ""}`} onClick={() => setSelected(everyone.id)}>
            <span className="role-dot" />
            @everyone
          </button>
        )}
      </div>
      <div className="role-editor">{role ? <RoleEditor key={role.id} guildId={guildId} role={role} locked={role.position >= myTop && !role.everyone} /> : <p className="settings-modal-desc">pick a role to edit it</p>}</div>
    </div>
  );
}

const SWATCHES = [0, 0x1abc9c, 0x2ecc71, 0x3498db, 0x9b59b6, 0xe91e63, 0xf1c40f, 0xe67e22, 0xe74c3c, 0x95a5a6, 0x607d8b, 0x11806a, 0x1f8b4c, 0x206694, 0x71368a, 0xad1457, 0xc27c0e, 0xa84300, 0x992d22];

function RoleEditor({ guildId, role, locked }: { guildId: number; role: Role; locked: boolean }) {
  const [name, setName] = useState(role.name);
  const [color, setColor] = useState(role.color);
  const [permissions, setPermissions] = useState(role.permissions);
  const [query, setQuery] = useState("");
  const myPerms = useChat((s) => guildPerms(s, guildId));
  const members = useChat((s) => s.members[guildId]);
  const users = useChat((s) => s.users);
  useEffect(() => {
    void loadMembers(guildId).catch(() => {});
  }, [guildId]);
  const holders = Object.values(members ?? {}).filter((m) => m.roles.includes(role.id));
  const dirty = name !== role.name || color !== role.color || permissions !== role.permissions;
  const canGrant = (bit: number) => has(myPerms, Permission.ADMINISTRATOR) || has(myPerms, bit);
  const visible = PERMISSION_INFO.filter((p) => !query || p.label.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <h2 className="settings-modal-h">Edit role — {role.everyone ? "@everyone" : role.name}</h2>
      {locked && <p className="chat-form-error">This role is at or above your highest role, so you can't change it.</p>}
      {!role.everyone && (
        <>
          <label className="chat-field">
            <span className="chat-field-label">Role name</span>
            <TextField value={name} maxLength={LIMITS.roleName} disabled={locked} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="chat-field">
            <span className="chat-field-label">Role colour</span>
            <div className="swatches">
              {SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={`swatch${swatch === color ? " is-active" : ""}`}
                  style={{ background: roleColor(swatch) ?? "var(--text-muted)" }}
                  aria-label={swatch ? `#${swatch.toString(16).padStart(6, "0")}` : "Default"}
                  disabled={locked}
                  onClick={() => setColor(swatch)}
                />
              ))}
              <input type="color" aria-label="Custom colour" value={`#${color.toString(16).padStart(6, "0")}`} disabled={locked} onChange={(event) => setColor(parseInt(event.target.value.slice(1), 16))} />
            </div>
          </div>
          <div className="chat-switch-row">
            <span>
              <strong>Display separately</strong>
              <small>Show members with this role apart in the member list.</small>
            </span>
            <Switch label="Display separately" checked={role.hoist} disabled={locked} onChange={(hoist) => attempt(() => updateRole(guildId, role.id, { hoist }))} />
          </div>
          <div className="chat-switch-row">
            <span>
              <strong>Allow anyone to @mention this role</strong>
              <small>Members without "Mention @everyone" can ping it too.</small>
            </span>
            <Switch label="Mentionable" checked={role.mentionable} disabled={locked} onChange={(mentionable) => attempt(() => updateRole(guildId, role.id, { mentionable }))} />
          </div>
        </>
      )}
      <Section title="Permissions">
        <TextField icon="search" size="sm" placeholder="search permissions" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="perm-list">
          {visible.map((p) => {
            const bit = Permission[p.name];
            return (
              <div key={p.name} className="chat-switch-row">
                <span>
                  <strong>{p.label}</strong>
                  <small>{p.description}</small>
                </span>
                <Switch
                  label={p.label}
                  checked={has(permissions, bit)}
                  disabled={locked || !canGrant(bit)}
                  onChange={(on) => setPermissions((current) => (on ? current | bit : current & ~bit))}
                />
              </div>
            );
          })}
        </div>
      </Section>
      {!role.everyone && (
        <Section title={`Members — ${holders.length}`}>
          <div className="role-members">
            {holders.map((m) => (
              <span key={m.userId} className="role-member">
                <Avatar user={users[m.userId]} size={20} /> {nameOf(users[m.userId], m)}
                {!locked && (
                  <button type="button" aria-label="Remove role" onClick={() => attempt(() => updateMember(guildId, m.userId, { roles: m.roles.filter((r) => r !== role.id) }))}>
                    <Icon name="x" size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
          {!locked && (
            <Button
              size="sm"
              variant="plain"
              className="role-delete"
              onClick={() =>
                void confirmAction({ title: `Delete '${role.name}'`, body: "Members lose it at once. This can't be undone.", confirmLabel: "Delete" }).then(
                  (ok) => ok && attempt(() => deleteRole(guildId, role.id)),
                )
              }
            >
              Delete role
            </Button>
          )}
        </Section>
      )}
      {dirty && !locked && (
        <div className="settings-save-bar">
          <span>careful — you have unsaved changes!</span>
          <Button variant="plain" onClick={() => { setName(role.name); setColor(role.color); setPermissions(role.permissions); }}>Reset</Button>
          <Button
            variant="primary"
            onClick={() =>
              attempt(
                () => updateRole(guildId, role.id, role.everyone ? { permissions } : { name: name.trim() || role.name, color, permissions }),
                "saved",
              )
            }
          >
            Save Changes
          </Button>
        </div>
      )}
    </>
  );
}

// ---- emoji ----

function Emojis({ guildId }: { guildId: number }) {
  const all = useChat((s) => s.emojis);
  const users = useChat((s) => s.users);
  const emojis = useMemo(() => Object.values(all).filter((e) => e.guildId === guildId), [all, guildId]);
  const file = useRef<HTMLInputElement>(null);
  const upload = (picked: File) => {
    const base = picked.name.replace(/\.[^.]+$/, "").replace(/[^\w]/g, "_").slice(0, 32);
    void promptText({ title: "Name your emoji", label: "Name", value: base.length >= 2 ? base : "emoji", maxLength: 32, confirmLabel: "Upload" }).then((name) => {
      if (!name) return;
      // GIFs keep their animation; everything else is shrunk to 128px.
      attempt(async () => createEmoji(guildId, name, picked.type === "image/gif" ? picked : await prepareImage(picked, 128, 128)), "emoji added");
    });
  };
  return (
    <>
      <h2 className="settings-modal-h">Emoji</h2>
      <p className="settings-modal-desc">
        Add up to {LIMITS.emojisPerGuild} custom emoji anyone here can use. Names are 2–32 letters, numbers or underscores. {emojis.length} / {LIMITS.emojisPerGuild} used.
      </p>
      <Button variant="primary" icon="plus" onClick={() => file.current?.click()} disabled={emojis.length >= LIMITS.emojisPerGuild}>
        Upload Emoji
      </Button>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(event) => {
          const picked = event.target.files?.[0];
          event.target.value = "";
          if (picked) upload(picked);
        }}
      />
      <ul className="emoji-admin">
        {emojis.map((emoji: Emoji) => (
          <li key={emoji.id}>
            <img src={apiUrl(emoji.url)} alt="" />
            <span className="emoji-admin-name">:{emoji.name}:</span>
            <span className="emoji-admin-by">{nameOf(users[emoji.creatorId])}</span>
            <IconButton
              icon="pencil"
              label="Rename"
              size="sm"
              onClick={() => void promptText({ title: "Rename emoji", label: "Name", value: emoji.name, maxLength: 32 }).then((name) => name && attempt(() => renameEmoji(guildId, emoji.id, name)))}
            />
            <IconButton icon="trash" label="Delete" size="sm" onClick={() => attempt(() => deleteEmoji(guildId, emoji.id))} />
          </li>
        ))}
      </ul>
    </>
  );
}

// ---- invites, bans ----

function Invites({ guildId }: { guildId: number }) {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const users = useChat((s) => s.users);
  const channels = useChat((s) => s.channels);
  useEffect(() => {
    void fetchGuildInvites(guildId).then(setInvites, () => setInvites([]));
  }, [guildId]);
  return (
    <>
      <h2 className="settings-modal-h">Invites</h2>
      {invites === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : invites.length === 0 ? (
        <p className="settings-modal-desc">No active invites. Create one from a channel's invite button.</p>
      ) : (
        <ul className="admin-list">
          {invites.map((invite) => (
            <li key={invite.code} className="admin-row">
              <Avatar user={users[invite.inviterId]} size={28} />
              <span className="admin-text">
                <strong>{invite.code}</strong>
                <small>
                  #{channels[invite.channelId]?.name ?? "?"} · {invite.uses}
                  {invite.maxUses ? `/${invite.maxUses}` : ""} uses · {invite.expiresAt ? `expires ${new Date(invite.expiresAt).toLocaleString()}` : "never expires"}
                </small>
              </span>
              <IconButton icon="copy" label="Copy link" size="sm" onClick={() => void navigator.clipboard?.writeText(inviteLink(invite.code)).catch(() => {})} />
              <IconButton
                icon="trash"
                label="Revoke"
                size="sm"
                onClick={() =>
                  attempt(async () => {
                    await deleteInvite(invite.code);
                    setInvites((list) => list?.filter((i) => i.code !== invite.code) ?? null);
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Bans({ guildId }: { guildId: number }) {
  const [bans, setBans] = useState<Ban[] | null>(null);
  useEffect(() => {
    void fetchBans(guildId).then(setBans, () => setBans([]));
  }, [guildId]);
  return (
    <>
      <h2 className="settings-modal-h">Bans</h2>
      {bans === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : bans.length === 0 ? (
        <p className="settings-modal-desc">No bans. Hopefully it stays that way.</p>
      ) : (
        <ul className="admin-list">
          {bans.map((ban) => (
            <li key={ban.userId} className="admin-row">
              <Avatar user={ban.user} size={32} />
              <span className="admin-text">
                <strong>{nameOf(ban.user)}</strong>
                <small>{ban.reason || "no reason given"}</small>
              </span>
              <Button
                size="sm"
                onClick={() =>
                  attempt(async () => {
                    await unbanMember(guildId, ban.userId);
                    setBans((list) => list?.filter((b) => b.userId !== ban.userId) ?? null);
                  }, "unbanned")
                }
              >
                Revoke Ban
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

