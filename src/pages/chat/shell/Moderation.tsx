// The moderation sections of Server Settings: members (filters and bulk
// actions), reports, AutoMod and the audit log.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AUDIT_ACTIONS,
  ChannelType,
  DEFAULT_AUTOMOD,
  Permission,
  has,
  topRolePosition,
  type AuditAction,
  type AuditEntry,
  type AutoModConfig,
  type Member,
  type Report,
} from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { IconButton } from "../../../ui/IconButton";
import { Select } from "../../../ui/Select";
import { TextField } from "../../../ui/TextField";
import { Avatar, formatDuration, nameOf, roleColor, SwitchRow } from "../common";
import { userMenuEntries } from "../messages";
import { decodeMentions } from "../messages/tokens";
import {
  attempt,
  banMember,
  chatStore,
  closeDialog,
  deleteMessage,
  escalateReport,
  fetchAuditLog,
  fetchAutoMod,
  fetchReports,
  jumpToMessage,
  kickMember,
  loadMembers,
  notify,
  openMenu,
  resolveReport,
  rolesOf,
  saveAutoMod,
  updateMember,
  useChat,
  useGuildPerms,
  warnMember,
  type AuditPage,
} from "../state";
import { promptText } from "./confirm";
import { Section } from "./SettingsModal";

const DAY = 24 * 60 * 60_000;

const TIMEOUT_CHOICES: { value: string; label: string }[] = [
  { value: "60", label: "60 seconds" },
  { value: "300", label: "5 minutes" },
  { value: "600", label: "10 minutes" },
  { value: "3600", label: "1 hour" },
  { value: "86400", label: "1 day" },
  { value: "604800", label: "1 week" },
];

/** Whether you may act on this member: not yourself, not the owner, below your top role (owners outrank all). */
function canActOn(guildId: number, userId: number): boolean {
  const s = chatStore.get();
  const guild = s.guilds[guildId];
  const meId = s.me?.id ?? 0;
  const me = s.members[guildId]?.[meId];
  const target = s.members[guildId]?.[userId];
  if (!guild || !me || !target || userId === meId || userId === guild.ownerId) return false;
  if (guild.ownerId === meId) return true;
  const roles = rolesOf(s, guildId);
  return topRolePosition(guild, roles, me) > topRolePosition(guild, roles, target);
}

// ---- members ----

type MemberFilter = "all" | "timed-out" | "new" | "no-roles";

export function Members({ guildId }: { guildId: number }) {
  const members = useChat((s) => s.members[guildId]);
  const users = useChat((s) => s.users);
  const roleRecord = useChat((s) => s.roles);
  const roles = useChat((s) => rolesOf(s, guildId)).filter((r) => !r.everyone);
  const perms = useGuildPerms(guildId);
  const [query, setQuery] = useState("");
  const [roleId, setRoleId] = useState("0");
  const [filter, setFilter] = useState<MemberFilter>("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadMembers(guildId).catch(() => {});
  }, [guildId]);

  const now = Date.now();
  const list = Object.values(members ?? {})
    .filter((m) => {
      const user = users[m.userId];
      const q = query.toLowerCase();
      if (q && !user?.username.includes(q) && !nameOf(user, m).toLowerCase().includes(q)) return false;
      if (roleId !== "0" && !m.roles.includes(Number(roleId))) return false;
      if (filter === "timed-out" && m.timeoutUntil <= now) return false;
      if (filter === "new" && now - m.joinedAt > 7 * DAY) return false;
      if (filter === "no-roles" && m.roles.length) return false;
      return true;
    })
    .sort((a, b) => b.joinedAt - a.joinedAt);
  const actionable = list.filter((m) => canActOn(guildId, m.userId));
  const picked = [...selected].filter((id) => members?.[id]);

  const toggle = (userId: number) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });

  /** Runs one action per picked member, then says how it went. */
  const bulk = async (label: string, action: (userId: number) => Promise<unknown>) => {
    setBusy(true);
    let failed = 0;
    for (const userId of picked) {
      try {
        await action(userId);
      } catch {
        failed++;
      }
    }
    setBusy(false);
    setSelected(new Set());
    notify(failed ? `${label}: ${picked.length - failed} done, ${failed} failed` : `${label}: ${picked.length} done`, failed > 0);
  };

  const withReason = (title: string, run: (reason: string) => void) =>
    void promptText({ title, label: "Reason (optional)", confirmLabel: "Confirm", maxLength: 512 }).then((reason) => reason !== null && run(reason));

  const assignable = roles.filter((r) => {
    const s = chatStore.get();
    const guild = s.guilds[guildId];
    const me = s.members[guildId]?.[s.me?.id ?? 0];
    return guild && me && (guild.ownerId === s.me?.id || r.position < topRolePosition(guild, rolesOf(s, guildId), me));
  });

  return (
    <>
      <h2 className="settings-modal-h">Server Members</h2>
      <div className="mod-filters">
        <TextField icon="search" size="sm" placeholder="search members" value={query} onChange={(event) => setQuery(event.target.value)} />
        <Select label="Role" size="sm" value={roleId} options={[{ value: "0", label: "Any role" }, ...roles.map((r) => ({ value: String(r.id), label: r.name }))]} onChange={setRoleId} />
        <Select<MemberFilter>
          label="Show"
          size="sm"
          value={filter}
          options={[
            { value: "all", label: "Everyone" },
            { value: "timed-out", label: "Timed out" },
            { value: "new", label: "Joined this week" },
            { value: "no-roles", label: "No roles" },
          ]}
          onChange={setFilter}
        />
      </div>
      <p className="settings-modal-desc">
        {list.length} members · tick people to act on several at once · right-click (or …) for one
      </p>
      {picked.length > 0 && (
        <div className="mod-bulk">
          <span>{picked.length} selected</span>
          {has(perms, Permission.MANAGE_ROLES) && assignable.length > 0 && (
            <>
              <Select
                label="Give role"
                size="sm"
                value="0"
                disabled={busy}
                options={[{ value: "0", label: "Give role…" }, ...assignable.map((r) => ({ value: String(r.id), label: r.name }))]}
                onChange={(value) => {
                  const id = Number(value);
                  if (!id) return;
                  void bulk("roles given", async (userId) => {
                    const current = chatStore.get().members[guildId]?.[userId]?.roles ?? [];
                    if (!current.includes(id)) await updateMember(guildId, userId, { roles: [...current, id] });
                  });
                }}
              />
              <Select
                label="Take role"
                size="sm"
                value="0"
                disabled={busy}
                options={[{ value: "0", label: "Take role…" }, ...assignable.map((r) => ({ value: String(r.id), label: r.name }))]}
                onChange={(value) => {
                  const id = Number(value);
                  if (!id) return;
                  void bulk("roles taken", async (userId) => {
                    const current = chatStore.get().members[guildId]?.[userId]?.roles ?? [];
                    if (current.includes(id)) await updateMember(guildId, userId, { roles: current.filter((r) => r !== id) });
                  });
                }}
              />
            </>
          )}
          {has(perms, Permission.MODERATE_MEMBERS) && (
            <Select
              label="Timeout"
              size="sm"
              value="0"
              disabled={busy}
              options={[{ value: "0", label: "Timeout…" }, ...TIMEOUT_CHOICES]}
              onChange={(value) => {
                const seconds = Number(value);
                if (seconds) withReason(`Time out ${picked.length} members for ${formatDuration(seconds)}`, (reason) => void bulk("timed out", (userId) => updateMember(guildId, userId, { timeoutUntil: Date.now() + seconds * 1000 }, reason)));
              }}
            />
          )}
          {has(perms, Permission.KICK_MEMBERS) && (
            <Button size="sm" disabled={busy} onClick={() => withReason(`Kick ${picked.length} members`, (reason) => void bulk("kicked", (userId) => kickMember(guildId, userId, reason)))}>
              Kick
            </Button>
          )}
          {has(perms, Permission.BAN_MEMBERS) && (
            <Button size="sm" className="chat-danger-btn" disabled={busy} onClick={() => withReason(`Ban ${picked.length} members`, (reason) => void bulk("banned", (userId) => banMember(guildId, userId, reason, 0)))}>
              Ban
            </Button>
          )}
          <Button size="sm" variant="plain" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}
      <ul className="admin-list">
        {actionable.length > 1 && (
          <li className="admin-row mod-select-all">
            <input
              type="checkbox"
              aria-label="Select everyone shown"
              checked={actionable.every((m) => selected.has(m.userId))}
              onChange={(event) => setSelected(event.target.checked ? new Set(actionable.map((m) => m.userId)) : new Set())}
            />
            <span className="admin-text">
              <small>select everyone shown you can act on ({actionable.length})</small>
            </span>
          </li>
        )}
        {list.map((m) => (
          <MemberRow key={m.userId} guildId={guildId} member={m} selectable={canActOn(guildId, m.userId)} selected={selected.has(m.userId)} onToggle={() => toggle(m.userId)} roleRecord={roleRecord} />
        ))}
      </ul>
    </>
  );
}

function MemberRow({
  guildId,
  member,
  selectable,
  selected,
  onToggle,
  roleRecord,
}: {
  guildId: number;
  member: Member;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  roleRecord: Record<number, { name: string; color: number } | undefined>;
}) {
  const user = useChat((s) => s.users[member.userId]);
  return (
    <li className="admin-row" onContextMenu={(event) => openMenu(event, userMenuEntries(member.userId, guildId))}>
      <input type="checkbox" aria-label={`Select ${nameOf(user, member)}`} checked={selected} disabled={!selectable} onChange={onToggle} />
      <Avatar user={user} size={32} />
      <span className="admin-text">
        <strong>{nameOf(user, member)}</strong>
        <small>
          {user?.username} · joined {new Date(member.joinedAt).toLocaleDateString()}
          {member.timeoutUntil > Date.now() && ` · timed out until ${new Date(member.timeoutUntil).toLocaleString()}`}
        </small>
      </span>
      <span className="admin-roles">
        {member.roles.slice(0, 3).map((id) => (
          <span key={id} className="profile-role">
            <span className="profile-role-dot" style={{ background: roleColor(roleRecord[id]?.color ?? 0) ?? "var(--text-muted)" }} />
            {roleRecord[id]?.name}
          </span>
        ))}
      </span>
      <IconButton icon="more" label="Member actions" size="sm" onClick={(event) => openMenu(event, userMenuEntries(member.userId, guildId))} />
    </li>
  );
}

// ---- reports ----

export function Reports({ guildId }: { guildId: number }) {
  const [closed, setClosed] = useState(false);
  const [reports, setReports] = useState<Report[] | null>(null);
  const open = useChat((s) => s.openReports[guildId] ?? 0);
  useEffect(() => {
    setReports(null);
    void fetchReports(guildId, closed).then(setReports, () => setReports([]));
  }, [guildId, closed, open]);
  const drop = (id: number) => setReports((list) => list?.filter((r) => r.id !== id) ?? null);
  return (
    <>
      <h2 className="settings-modal-h">Reports</h2>
      <p className="settings-modal-desc">Messages members flagged for you. Reports keep a copy of the message, so you can still act after it's deleted.</p>
      <div className="mod-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={!closed} className={!closed ? "is-active" : ""} onClick={() => setClosed(false)}>
          Open{open ? ` (${open})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={closed} className={closed ? "is-active" : ""} onClick={() => setClosed(true)}>
          Closed
        </button>
      </div>
      {reports === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : reports.length === 0 ? (
        <p className="settings-modal-desc">{closed ? "Nothing closed yet." : "No open reports. All quiet."}</p>
      ) : (
        <ul className="mod-cards">
          {reports.map((report) => (
            <ReportCard key={report.id} report={report} onDone={() => drop(report.id)} />
          ))}
        </ul>
      )}
    </>
  );
}

function ReportCard({ report, onDone }: { report: Report; onDone: () => void }) {
  const author = useChat((s) => s.users[report.snapshot.authorId]);
  const reporter = useChat((s) => s.users[report.reporterId]);
  const resolver = useChat((s) => s.users[report.resolvedBy]);
  const channel = useChat((s) => s.channels[report.channelId]);
  const authorMember = useChat((s) => s.members[report.guildId]?.[report.snapshot.authorId]);
  const perms = useGuildPerms(report.guildId);
  const content = report.snapshot.content ? decodeMentions(report.snapshot.content, report.channelId) : "";
  const close = (status: "resolved" | "dismissed") =>
    attempt(async () => {
      await resolveReport(report.guildId, report.id, status);
      onDone();
    }, status === "resolved" ? "report resolved" : "report dismissed");
  const actOn = authorMember && canActOn(report.guildId, report.snapshot.authorId);
  return (
    <li className="mod-card">
      <div className="mod-card-head">
        <Avatar user={author} size={32} />
        <span className="admin-text">
          <strong>{nameOf(author, authorMember)}</strong>
          <small>
            in #{channel?.name ?? "deleted-channel"} · {new Date(report.snapshot.createdAt).toLocaleString()}
          </small>
        </span>
      </div>
      <blockquote className="mod-card-quote">
        {content || <em>no text</em>}
        {report.snapshot.attachments > 0 && <small> · {report.snapshot.attachments} attachment{report.snapshot.attachments === 1 ? "" : "s"}</small>}
      </blockquote>
      <p className="mod-card-reason">
        <strong>{nameOf(reporter)}</strong> reported it {new Date(report.createdAt).toLocaleString()}: {report.reason}
      </p>
      {report.status !== "open" ? (
        <p className="mod-card-reason">
          {report.status} by {nameOf(resolver)}
          {report.resolution && `: ${report.resolution}`}
        </p>
      ) : (
        <div className="mod-card-actions">
          {channel && (
            <Button
              size="sm"
              onClick={() => {
                closeDialog();
                jumpToMessage(report.channelId, report.messageId, report.guildId);
              }}
            >
              Jump to message
            </Button>
          )}
          {channel && has(perms, Permission.MANAGE_MESSAGES) && (
            <Button size="sm" onClick={() => attempt(() => deleteMessage(report.channelId, report.messageId), "message deleted")}>
              Delete message
            </Button>
          )}
          {actOn && has(perms, Permission.MODERATE_MEMBERS) && (
            <>
              <Button
                size="sm"
                onClick={() =>
                  void promptText({ title: `Warn ${nameOf(author)}`, label: "Reason", value: report.reason, confirmLabel: "Warn", maxLength: 512 }).then(
                    (reason) => reason && attempt(() => warnMember(report.guildId, report.snapshot.authorId, reason), "warned"),
                  )
                }
              >
                Warn
              </Button>
              <Button size="sm" onClick={() => attempt(() => updateMember(report.guildId, report.snapshot.authorId, { timeoutUntil: Date.now() + 60 * 60_000 }, report.reason), "timed out for 1 hour")}>
                Timeout 1h
              </Button>
            </>
          )}
          {actOn && has(perms, Permission.BAN_MEMBERS) && (
            <Button size="sm" className="chat-danger-btn" onClick={() => attempt(() => banMember(report.guildId, report.snapshot.authorId, report.reason, 0), "banned")}>
              Ban
            </Button>
          )}
          <span className="mod-card-spacer" />
          <Button size="sm" variant="plain" title="For what a server can't handle alone: threats, illegal content, raids" onClick={() => attempt(() => escalateReport(report.guildId, report.id), "sent to breeze staff")}>
            Send to breeze staff
          </Button>
          <Button size="sm" variant="plain" onClick={() => close("dismissed")}>
            Dismiss
          </Button>
          <Button size="sm" variant="primary" onClick={() => close("resolved")}>
            Resolve
          </Button>
        </div>
      )}
    </li>
  );
}

// ---- AutoMod ----

const listText = (items: string[]) => items.join(", ");
const parseList = (text: string) =>
  text
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);

export function AutoMod({ guildId }: { guildId: number }) {
  const [saved, setSaved] = useState<AutoModConfig | null>(null);
  const [draft, setDraft] = useState<AutoModConfig>(DEFAULT_AUTOMOD);
  const [words, setWords] = useState("");
  const [domains, setDomains] = useState("");
  const channels = useChat((s) => s.channels);
  const roles = useChat((s) => rolesOf(s, guildId)).filter((r) => !r.everyone);
  const textChannels = Object.values(channels).filter((c) => c.guildId === guildId && (c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT));

  const load = (config: AutoModConfig) => {
    setSaved(config);
    setDraft(config);
    setWords(listText(config.blockedWords));
    setDomains(listText(config.allowedDomains));
  };
  useEffect(() => {
    void fetchAutoMod(guildId).then(load, (error: unknown) => notify(error, true));
  }, [guildId]);

  const next: AutoModConfig = { ...draft, blockedWords: parseList(words), allowedDomains: parseList(domains) };
  const dirty = saved !== null && JSON.stringify(next) !== JSON.stringify(saved);
  const set = (changes: Partial<AutoModConfig>) => setDraft((d) => ({ ...d, ...changes }));
  const toggleId = (key: "exemptRoleIds" | "exemptChannelIds", id: number) =>
    set({ [key]: draft[key].includes(id) ? draft[key].filter((x) => x !== id) : [...draft[key], id] });

  if (!saved) return <p className="settings-modal-desc">loading…</p>;
  return (
    <>
      <h2 className="settings-modal-h">AutoMod</h2>
      <p className="settings-modal-desc">Stops messages before anyone sees them. Moderators (Manage Messages) are never filtered.</p>
      <SwitchRow label="AutoMod is on" hint="Nothing below applies while this is off." checked={draft.enabled} onChange={(enabled) => set({ enabled })} />
      <Section title="Blocked words" description="Separate with commas. Whole words only; * matches the rest of a word, so bad* also stops badly.">
        <textarea className="chat-textarea" rows={3} value={words} placeholder="word, another phrase, prefix*" onChange={(event) => setWords(event.target.value)} />
      </Section>
      <Section title="Links">
        <SwitchRow label="Block invite links" hint="Links to other servers, here or on Discord." checked={draft.blockInvites} onChange={(blockInvites) => set({ blockInvites })} />
        <SwitchRow label="Block all links" checked={draft.blockLinks} onChange={(blockLinks) => set({ blockLinks })} />
        {draft.blockLinks && (
          <label className="chat-field">
            <span className="chat-field-label">Except these sites (subdomains count)</span>
            <TextField value={domains} placeholder="youtube.com, wikipedia.org" onChange={(event) => setDomains(event.target.value)} />
          </label>
        )}
      </Section>
      <Section title="Spam">
        <label className="chat-field">
          <span className="chat-field-label">Most mentions in one message (0 for no limit)</span>
          <TextField type="number" min={0} max={50} value={draft.mentionLimit} onChange={(event) => set({ mentionLimit: Number(event.target.value) || 0 })} />
        </label>
        <div className="mod-inline">
          <label className="chat-field">
            <span className="chat-field-label">More than this many messages (0 for off)</span>
            <TextField type="number" min={0} max={50} value={draft.spam.messages} onChange={(event) => set({ spam: { ...draft.spam, messages: Number(event.target.value) || 0 } })} />
          </label>
          <label className="chat-field">
            <span className="chat-field-label">within seconds</span>
            <TextField type="number" min={1} max={120} value={draft.spam.seconds} onChange={(event) => set({ spam: { ...draft.spam, seconds: Number(event.target.value) || 1 } })} />
          </label>
        </div>
      </Section>
      <Section title="When a rule is broken" description="The message is always blocked, and the sender told why.">
        <Select
          label="Also time them out"
          value={String(draft.timeoutSeconds)}
          options={[{ value: "0", label: "Don't time out" }, ...TIMEOUT_CHOICES]}
          onChange={(value) => set({ timeoutSeconds: Number(value) })}
        />
        <Select
          label="Alert channel"
          value={String(draft.alertChannelId ?? 0)}
          options={[{ value: "0", label: "No alerts" }, ...textChannels.map((c) => ({ value: String(c.id), label: `Alert in #${c.name}` }))]}
          onChange={(value) => set({ alertChannelId: Number(value) || null })}
        />
      </Section>
      <Section title="Exempt roles">
        <div className="mod-chips">
          {roles.length === 0 && <span className="settings-modal-desc">No roles yet.</span>}
          {roles.map((r) => (
            <button key={r.id} type="button" className={`mod-chip${draft.exemptRoleIds.includes(r.id) ? " is-on" : ""}`} aria-pressed={draft.exemptRoleIds.includes(r.id)} onClick={() => toggleId("exemptRoleIds", r.id)}>
              <span className="profile-role-dot" style={{ background: roleColor(r.color) ?? "var(--text-muted)" }} />
              {r.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Exempt channels">
        <div className="mod-chips">
          {textChannels.map((c) => (
            <button key={c.id} type="button" className={`mod-chip${draft.exemptChannelIds.includes(c.id) ? " is-on" : ""}`} aria-pressed={draft.exemptChannelIds.includes(c.id)} onClick={() => toggleId("exemptChannelIds", c.id)}>
              #{c.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Warnings" description="Every this-many warnings, the member is timed out automatically (0 for never).">
        <div className="mod-inline">
          <label className="chat-field">
            <span className="chat-field-label">Warnings</span>
            <TextField type="number" min={0} max={50} value={draft.warnThreshold} onChange={(event) => set({ warnThreshold: Number(event.target.value) || 0 })} />
          </label>
          <Select label="Timeout" value={String(draft.warnTimeoutSeconds)} options={TIMEOUT_CHOICES} onChange={(value) => set({ warnTimeoutSeconds: Number(value) })} />
        </div>
      </Section>
      {dirty && (
        <div className="settings-save-bar">
          <span>careful — you have unsaved changes!</span>
          <Button variant="plain" onClick={() => load(saved)}>
            Reset
          </Button>
          <Button variant="primary" onClick={() => attempt(async () => load(await saveAutoMod(guildId, next)), "AutoMod saved")}>
            Save Changes
          </Button>
        </div>
      )}
    </>
  );
}

// ---- audit log ----

const ACTION_LABEL: Record<AuditAction, string> = {
  guild_update: "Server updated",
  channel_create: "Channel created",
  channel_update: "Channel updated",
  channel_delete: "Channel deleted",
  overwrite_update: "Channel permissions changed",
  overwrite_delete: "Channel permission removed",
  role_create: "Role created",
  role_update: "Role updated",
  role_delete: "Role deleted",
  member_kick: "Kick",
  member_ban: "Ban",
  member_unban: "Unban",
  member_timeout: "Timeout",
  member_nick: "Nickname changed",
  member_roles: "Member roles changed",
  member_voice: "Voice moderation",
  message_delete: "Message deleted",
  message_purge: "Messages purged",
  message_pin: "Pin",
  invite_create: "Invite created",
  invite_delete: "Invite deleted",
  emoji_create: "Emoji added",
  emoji_update: "Emoji renamed",
  emoji_delete: "Emoji deleted",
  automod_update: "AutoMod rules changed",
  automod_block: "AutoMod blocked a message",
  automod_timeout: "AutoMod timeout",
  warning_add: "Warning",
  warning_remove: "Warning removed",
  report_resolve: "Report closed",
};

export function AuditLog({ guildId }: { guildId: number }) {
  const [userId, setUserId] = useState("0");
  const [action, setAction] = useState("");
  const [page, setPage] = useState<AuditPage | null>(null);
  const [more, setMore] = useState(false);
  const members = useChat((s) => s.members[guildId]);
  const users = useChat((s) => s.users);
  useEffect(() => {
    void loadMembers(guildId).catch(() => {});
  }, [guildId]);
  useEffect(() => {
    setPage(null);
    void fetchAuditLog(guildId, { userId: Number(userId) || undefined, action: action || undefined }).then(
      (p) => {
        setPage(p);
        setMore(p.entries.length === 50);
      },
      (error: unknown) => {
        notify(error, true);
        setPage({ entries: [], users: [] });
      },
    );
  }, [guildId, userId, action]);
  const loadMore = () => {
    const last = page?.entries.at(-1);
    if (!last) return;
    void fetchAuditLog(guildId, { userId: Number(userId) || undefined, action: action || undefined, before: last.id }).then((p) => {
      setPage((current) => ({ entries: [...(current?.entries ?? []), ...p.entries], users: [] }));
      setMore(p.entries.length === 50);
    });
  };
  const people = useMemo(
    () =>
      Object.values(members ?? {})
        .map((m) => ({ value: String(m.userId), label: nameOf(users[m.userId], m) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [members, users],
  );
  return (
    <>
      <h2 className="settings-modal-h">Audit Log</h2>
      <div className="mod-filters">
        <Select label="Person" size="sm" value={userId} options={[{ value: "0", label: "Anyone" }, ...people]} onChange={setUserId} />
        <Select label="Action" size="sm" value={action} options={[{ value: "", label: "Every action" }, ...AUDIT_ACTIONS.map((a) => ({ value: a, label: ACTION_LABEL[a] }))]} onChange={setAction} />
      </div>
      {page === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : page.entries.length === 0 ? (
        <p className="settings-modal-desc">Nothing logged{userId !== "0" || action ? " for that filter" : " yet"}.</p>
      ) : (
        <ul className="admin-list">
          {page.entries.map((entry) => (
            <AuditRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
      {more && (
        <Button size="sm" onClick={loadMore}>
          Load older
        </Button>
      )}
    </>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const actor = useChat((s) => s.users[entry.actorId]);
  const target = useChat((s) => (entry.targetType === "user" ? s.users[Number(entry.targetId)] : undefined));
  const channels = useChat((s) => s.channels);
  const roles = useChat((s) => s.roles);
  const who = entry.actorId ? nameOf(actor) : "AutoMod";
  const subject =
    entry.targetType === "user"
      ? nameOf(target)
      : entry.targetType === "channel"
        ? `#${channels[Number(entry.targetId)]?.name ?? String(entry.changes.channel ?? entry.changes.name ?? "deleted-channel")}`
        : entry.targetType === "role"
          ? (roles[Number(entry.targetId)]?.name ?? String(entry.changes.name ?? "deleted role"))
          : entry.targetType === "invite"
            ? entry.targetId
            : "";
  return (
    <li className="admin-row mod-audit-row">
      {entry.actorId ? <Avatar user={actor} size={32} /> : <span className="mod-automod-avatar" aria-hidden="true">AM</span>}
      <span className="admin-text">
        <strong>
          {who} · {ACTION_LABEL[entry.action] ?? entry.action}
          {subject && <> · {subject}</>}
        </strong>
        <small>
          {new Date(entry.createdAt).toLocaleString()}
          {entry.reason && <> · reason: {entry.reason}</>}
        </small>
        <AuditChanges entry={entry} />
      </span>
    </li>
  );
}

function AuditChanges({ entry }: { entry: AuditEntry }) {
  const roles = useChat((s) => s.roles);
  const parts: ReactNode[] = [];
  for (const [key, value] of Object.entries(entry.changes)) {
    if (key === "channel" || (key === "name" && !Array.isArray(value)) || key === "role") continue;
    if (key === "permissions") parts.push("permissions changed");
    else if (key === "content") parts.push(<q key={key}>{String(value)}</q>);
    else if (key === "until") parts.push(Number(value) ? `until ${new Date(Number(value)).toLocaleString()}` : "timeout removed");
    else if ((key === "added" || key === "removed") && Array.isArray(value)) {
      if (value.length) parts.push(`${key === "added" ? "+" : "−"}${value.map((id) => roles[Number(id)]?.name ?? "role").join(", ")}`);
    } else if (Array.isArray(value) && value.length === 2) parts.push(`${key}: ${String(value[0] ?? "none") || "none"} → ${String(value[1] ?? "none") || "none"}`);
    else parts.push(`${key}: ${String(value)}`);
  }
  if (!parts.length) return null;
  return (
    <small className="mod-audit-changes">
      {parts.map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </small>
  );
}
