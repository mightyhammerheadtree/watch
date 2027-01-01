// The breeze staff panel: site-wide reports (DMs, and ones servers pass up),
// account lookup with warnings, mutes, message management, suspensions and
// device/network bans, servers, the staff audit log, and the staff team with
// grantable permissions.
import { useEffect, useState, type ReactNode } from "react";
import {
  CHAT_FEATURE_INFO,
  ChannelType,
  STAFF_PERMISSION_INFO,
  StaffPermission,
  type ChatFeatures,
  type ChatUser,
  type Message,
  type NetworkBan,
  type PurgeWindow,
  type StaffAuditEntry,
  type StaffChannelRef,
  type StaffGuild,
  type StaffMember,
  type StaffMessagePage,
  type StaffReport,
} from "../../../lib/chat-protocol";
import { Button } from "../../../ui/Button";
import { IconButton } from "../../../ui/IconButton";
import { Select } from "../../../ui/Select";
import { TextField } from "../../../ui/TextField";
import { Avatar, nameOf, SwitchRow } from "../common";
import {
  attempt,
  banUserNetworks,
  chatStore,
  closeDialog,
  fetchNetworkBans,
  fetchReportContext,
  fetchStaffAudit,
  fetchStaffMembers,
  fetchStaffMessages,
  fetchStaffReports,
  fetchStaffUser,
  jumpToMessage,
  liftUserNetworkBans,
  notify,
  removeNetworkBan,
  resolveStaffReport,
  searchStaffGuilds,
  searchStaffUsers,
  setStaffPermissions,
  updateChatFeatures,
  staffDeleteGuild,
  staffDeleteMessage,
  staffMuteUser,
  staffPurgeMessages,
  staffRemoveWarning,
  staffUnmuteUser,
  staffWarnUser,
  suspendUser,
  unsuspendUser,
  useChat,
  type StaffUserView,
} from "../state";
import { confirmAction, promptText } from "./confirm";
import { Section, SettingsModal, type SettingsTab } from "./SettingsModal";

const DAY = 86_400;
const SUSPEND_FOR = [
  { value: String(3600), label: "1 hour" },
  { value: String(DAY), label: "1 day" },
  { value: String(7 * DAY), label: "1 week" },
  { value: String(30 * DAY), label: "30 days" },
  { value: "0", label: "Until lifted" },
];
/** Discord's timeout lengths, plus until lifted. */
const MUTE_FOR = [
  { value: "60", label: "60 seconds" },
  { value: "300", label: "5 minutes" },
  { value: "600", label: "10 minutes" },
  { value: "3600", label: "1 hour" },
  { value: String(DAY), label: "1 day" },
  { value: String(7 * DAY), label: "1 week" },
  { value: "0", label: "Until lifted" },
];
const PURGE_OPTIONS: { value: PurgeWindow; label: string }[] = [
  { value: "hour", label: "Last hour" },
  { value: "day", label: "Last 24 hours" },
  { value: "week", label: "Last 7 days" },
  { value: "all", label: "All time" },
];

/** Message text with mention tokens turned back into names (staff may not be in the conversation). */
function plain(content: string): string {
  const s = chatStore.get();
  return content
    .replace(/<@!?(\d+)>/g, (_, id: string) => `@${s.users[Number(id)]?.username ?? "someone"}`)
    .replace(/<@&(\d+)>/g, (_, id: string) => `@${s.roles[Number(id)]?.name ?? "role"}`)
    .replace(/<#(\d+)>/g, (_, id: string) => `#${s.channels[Number(id)]?.name ?? "channel"}`)
    .replace(/<a?:(\w+):\d+>/g, ":$1:");
}

const when = (ms: number) => new Date(ms).toLocaleString();

export function StaffPanel({ tab, userId: initialUser }: { tab?: string; userId?: number }) {
  const permissions = useChat((s) => s.staffPermissions);
  const open = useChat((s) => s.staffOpenReports);
  const [active, setActive] = useState(initialUser ? "users" : (tab ?? "reports"));
  const [userId, setUserId] = useState<number | null>(initialUser ?? null);
  const can = (bit: number) => (permissions & bit) !== 0;
  const tabs: SettingsTab[] = [{ heading: "breeze staff" }];
  if (can(StaffPermission.REPORTS)) tabs.push({ id: "reports", label: open ? `Reports (${open})` : "Reports" });
  tabs.push({ id: "users", label: "Users" });
  if (can(StaffPermission.NETWORK_BANS)) tabs.push({ id: "network", label: "Device & Network Bans" });
  if (can(StaffPermission.SERVERS)) tabs.push({ id: "servers", label: "Servers" });
  if (can(StaffPermission.AUDIT)) tabs.push({ id: "audit", label: "Audit Log" });
  if (can(StaffPermission.FEATURES)) tabs.push({ id: "features", label: "Chat Features" });
  const ids = tabs.flatMap((t) => ("id" in t ? [t.id] : []));
  const current = ids.includes(active) ? active : "users";
  /** Reports and lists open an account in the Users tab. */
  const openUser = (id: number) => {
    setUserId(id);
    setActive("users");
  };
  return (
    <SettingsModal title="Staff Panel" tabs={tabs} active={current} onTab={setActive}>
      {current === "reports" && <StaffReports onUser={openUser} />}
      {current === "users" && <Users selected={userId} onSelect={setUserId} />}
      {current === "network" && <NetworkBans onUser={openUser} />}
      {current === "servers" && <Servers onUser={openUser} />}
      {current === "audit" && <Audit onUser={openUser} />}
      {current === "team" && <Team />}
      {current === "features" && <ChatFeaturesSection />}
    </SettingsModal>
  );
}

function UserChip({ user, onClick }: { user: ChatUser | undefined; onClick?: () => void }) {
  return (
    <button type="button" className="staff-user-chip" onClick={onClick} disabled={!onClick}>
      <Avatar user={user} size={20} />
      <span>{nameOf(user)}</span>
      <small>{user?.username}</small>
    </button>
  );
}

// ---- reports ----

function StaffReports({ onUser }: { onUser: (id: number) => void }) {
  const [closed, setClosed] = useState(false);
  const [reports, setReports] = useState<StaffReport[] | null>(null);
  const open = useChat((s) => s.staffOpenReports);
  useEffect(() => {
    setReports(null);
    void fetchStaffReports(closed).then(setReports, (error: unknown) => {
      notify(error, true);
      setReports([]);
    });
  }, [closed, open]);
  return (
    <>
      <h2 className="settings-modal-h">Reports</h2>
      <p className="settings-modal-desc">Reported DMs and group DMs, and reports servers sent up. Each keeps a copy of the message.</p>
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
        <p className="settings-modal-desc">{closed ? "Nothing closed yet." : "No open reports."}</p>
      ) : (
        <ul className="mod-cards">
          {reports.map((r) => (
            <StaffReportCard key={r.id} report={r} onUser={onUser} onDone={() => setReports((list) => list?.filter((x) => x.id !== r.id) ?? null)} />
          ))}
        </ul>
      )}
    </>
  );
}

function StaffReportCard({ report, onUser, onDone }: { report: StaffReport; onUser: (id: number) => void; onDone: () => void }) {
  const author = useChat((s) => s.users[report.snapshot.authorId]);
  const reporter = useChat((s) => s.users[report.reporterId]);
  const resolver = useChat((s) => s.users[report.resolvedBy]);
  const guild = useChat((s) => (report.guildId ? s.guilds[report.guildId] : undefined));
  const [context, setContext] = useState<(Message & { author: ChatUser })[] | null>(null);
  const close = (status: "resolved" | "dismissed") =>
    attempt(async () => {
      await resolveStaffReport(report.id, status);
      onDone();
    }, `report ${status}`);
  return (
    <li className="mod-card">
      <div className="mod-card-head">
        <Avatar user={author} size={32} />
        <span className="admin-text">
          <strong>{nameOf(author)}</strong>
          <small>
            {report.guildId === null ? "in a DM" : `in ${guild?.name ?? "a server"} (sent up by its moderators)`} · {when(report.snapshot.createdAt)}
          </small>
        </span>
      </div>
      <blockquote className="mod-card-quote">
        {plain(report.snapshot.content) || <em>no text</em>}
        {report.snapshot.attachments > 0 && <small> · {report.snapshot.attachments} attachment(s)</small>}
      </blockquote>
      <p className="mod-card-reason">
        <strong>{nameOf(reporter)}</strong> reported it {when(report.createdAt)}: {report.reason}
      </p>
      {context && (
        <ol className="staff-context">
          {context.map((m) => (
            <li key={m.id} className={m.id === report.messageId ? "is-reported" : undefined}>
              <strong>{nameOf(m.author)}</strong> {plain(m.content) || <em>(attachment or system message)</em>}
            </li>
          ))}
        </ol>
      )}
      {report.status !== "open" ? (
        <p className="mod-card-reason">
          {report.status} by {nameOf(resolver)}
          {report.resolution && `: ${report.resolution}`}
        </p>
      ) : (
        <div className="mod-card-actions">
          {!context && (
            <Button size="sm" onClick={() => attempt(async () => setContext((await fetchReportContext(report.id)).slice().reverse()))}>
              Show conversation
            </Button>
          )}
          <Button
            size="sm"
            onClick={() =>
              void confirmAction({ title: "Delete this message?", body: "It's removed for everyone in the conversation.", confirmLabel: "Delete" }).then(
                (ok) => ok && attempt(() => staffDeleteMessage(report.channelId, report.messageId, report.reason), "message deleted"),
              )
            }
          >
            Delete message
          </Button>
          <Button size="sm" onClick={() => onUser(report.snapshot.authorId)}>
            Look up {nameOf(author)}
          </Button>
          <span className="mod-card-spacer" />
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

// ---- users ----

function Users({ selected, onSelect }: { selected: number | null; onSelect: (id: number | null) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ user: ChatUser; suspended: boolean }[] | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => void searchStaffUsers(query.trim()).then(setResults, () => setResults([])), 200);
    return () => clearTimeout(timer);
  }, [query]);
  if (selected !== null) return <UserDetail userId={selected} onBack={() => onSelect(null)} onSelect={onSelect} />;
  return (
    <>
      <h2 className="settings-modal-h">Users</h2>
      <TextField icon="search" size="sm" placeholder="username or display name" value={query} onChange={(event) => setQuery(event.target.value)} />
      <p className="settings-modal-desc">{query.trim() ? "Matches:" : "Recently suspended:"}</p>
      <ul className="admin-list">
        {results?.map(({ user, suspended }) => (
          <li key={user.id}>
            <button type="button" className="admin-row staff-row-button" onClick={() => onSelect(user.id)}>
              <Avatar user={user} size={32} />
              <span className="admin-text">
                <strong>{nameOf(user)}</strong>
                <small>
                  {user.username}
                  {suspended && " · suspended"}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function UserDetail({ userId, onBack, onSelect }: { userId: number; onBack: () => void; onSelect: (id: number) => void }) {
  const permissions = useChat((s) => s.staffPermissions);
  const [detail, setDetail] = useState<StaffUserView | null>(null);
  const [view, setView] = useState<"overview" | "messages">("overview");
  const [reason, setReason] = useState("");
  const [seconds, setSeconds] = useState(String(7 * DAY));
  const [devices, setDevices] = useState(false);
  const [ips, setIps] = useState(false);
  const reload = () => void fetchStaffUser(userId).then(setDetail, (error: unknown) => notify(error, true));
  useEffect(reload, [userId]);
  if (!detail) return <p className="settings-modal-desc">loading…</p>;
  const canSuspend = (permissions & StaffPermission.SUSPEND) !== 0;
  const canNetwork = (permissions & StaffPermission.NETWORK_BANS) !== 0;
  const canMessages = (permissions & StaffPermission.MESSAGES) !== 0;
  const { user, suspension, mute } = detail;
  const run = (action: () => Promise<unknown>, done: string) =>
    attempt(async () => {
      await action();
      reload();
    }, done);
  const head = (
    <>
      <div className="staff-detail-head">
        <IconButton icon="arrow-left" label="Back to search" size="sm" onClick={onBack} />
        <Avatar user={user} size={48} />
        <span className="admin-text">
          <strong>{nameOf(user)}</strong>
          <small>
            {user.username} · joined breeze {new Date(user.createdAt).toLocaleDateString()}
          </small>
        </span>
      </div>
      {canMessages && (
        <div className="mod-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view === "overview"} className={view === "overview" ? "is-active" : ""} onClick={() => setView("overview")}>
            Overview
          </button>
          <button type="button" role="tab" aria-selected={view === "messages"} className={view === "messages" ? "is-active" : ""} onClick={() => setView("messages")}>
            Messages
          </button>
        </div>
      )}
    </>
  );
  if (canMessages && view === "messages") {
    return (
      <>
        {head}
        <UserMessages user={user} />
      </>
    );
  }
  return (
    <>
      {head}
      <dl className="staff-facts">
        <Fact label="Status">
          {suspension
            ? `suspended${suspension.until ? ` until ${when(suspension.until)}` : " until lifted"}${suspension.reason ? `: ${suspension.reason}` : ""}`
            : mute
              ? `muted${mute.until ? ` until ${when(mute.until)}` : " until lifted"}${mute.reason ? `: ${mute.reason}` : ""}`
              : "can use chat"}
        </Fact>
        <Fact label="Servers">{detail.guilds.length ? detail.guilds.map((g) => `${g.name}${g.owner ? " (owner)" : ""}`).join(", ") : "none"}</Fact>
        <Fact label="Warnings">
          {detail.warnings} in servers, {detail.staffWarnings.length} from staff
        </Fact>
        <Fact label="Reported">{detail.reportsAgainst} time(s)</Fact>
        <Fact label="Seen on">
          {detail.devices} device(s), {detail.networks} network(s) in the last 30 days
        </Fact>
      </dl>
      <StaffWarnings detail={detail} onChange={reload} />
      <MuteSection detail={detail} onChange={reload} />
      {detail.linked.length > 0 && (
        <Section title="Other accounts on the same devices or networks" description="Shared networks (schools, homes) link people who aren't the same person; a shared device is stronger evidence.">
          <div className="staff-linked">
            {detail.linked.map((l) => (
              <span key={l.user.id} className="staff-linked-item">
                <UserChip user={l.user} onClick={() => onSelect(l.user.id)} />
                <small>{l.via.map((v) => (v === "ip" ? "network" : "device")).join(" + ")}</small>
              </span>
            ))}
          </div>
        </Section>
      )}
      {detail.networkBans.length > 0 && (
        <Section title="Device and network bans from this account">
          <ul className="admin-list">
            {detail.networkBans.map((b) => (
              <NetworkBanRow key={b.id} ban={b} onRemoved={reload} />
            ))}
          </ul>
          {canNetwork && (
            <Button size="sm" onClick={() => run(() => liftUserNetworkBans(user.id), "bans lifted")}>
              Lift all chat-wide ones
            </Button>
          )}
        </Section>
      )}
      {(canSuspend || canNetwork) && (
        <Section title={suspension ? "Suspended" : "Suspend from chat"} description="A suspension closes their chat everywhere at once. The rest of breeze keeps working for them.">
          {suspension && canSuspend && (
            <Button size="sm" onClick={() => run(() => unsuspendUser(user.id), "suspension lifted")}>
              Lift suspension
            </Button>
          )}
          <label className="chat-field">
            <span className="chat-field-label">Reason (they see it)</span>
            <TextField value={reason} maxLength={512} onChange={(event) => setReason(event.target.value)} />
          </label>
          {canSuspend && <Select label="For" value={seconds} options={SUSPEND_FOR} onChange={setSeconds} />}
          {canNetwork && (
            <>
              <SwitchRow label="Also ban their devices" hint="Every browser they used chat from lately. New accounts there can't use chat. Clearing site data gets around it." checked={devices} onChange={setDevices} />
              <SwitchRow
                label="Also ban their networks for a week"
                hint="Everyone on those IPs is shut out too — a whole school or household. Only for raids and repeat evaders."
                checked={ips}
                onChange={setIps}
              />
            </>
          )}
          <div className="inline-row">
            {canSuspend && (
              <Button
                variant="primary"
                className="chat-danger-btn"
                onClick={() => run(() => suspendUser(user.id, { reason: reason.trim(), seconds: Number(seconds), banDevices: devices, banIps: ips }), `${user.username} suspended`)}
              >
                {suspension ? "Update suspension" : "Suspend"}
              </Button>
            )}
            {canNetwork && (devices || ips) && (
              <Button onClick={() => run(() => banUserNetworks(user.id, { reason: reason.trim(), devices, ips }), "banned")}>Only ban devices/networks</Button>
            )}
          </div>
        </Section>
      )}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

// ---- warnings, mutes and messages (in the user detail) ----

function StaffWarnings({ detail, onChange }: { detail: StaffUserView; onChange: () => void }) {
  const canWarn = useChat((s) => (s.staffPermissions & StaffPermission.WARN) !== 0);
  const users = useChat((s) => s.users);
  const [reason, setReason] = useState("");
  if (!canWarn && !detail.staffWarnings.length) return null;
  const warn = () =>
    attempt(async () => {
      await staffWarnUser(detail.user.id, reason.trim());
      setReason("");
      onChange();
    }, `${detail.user.username} warned`);
  return (
    <Section title="Warnings from staff" description="They see a warning the moment it's sent, and on their own profile after. They don't see who sent it.">
      {detail.staffWarnings.length > 0 && (
        <ul className="admin-list">
          {detail.staffWarnings.map((w) => (
            <li key={w.id} className="admin-row">
              <span className="admin-text">
                <strong>{w.reason}</strong>
                <small>
                  by {nameOf(users[w.moderatorId])} {when(w.createdAt)}
                </small>
              </span>
              {canWarn && (
                <IconButton
                  icon="trash"
                  label="Remove this warning"
                  size="sm"
                  onClick={() =>
                    attempt(async () => {
                      await staffRemoveWarning(w.id);
                      onChange();
                    }, "warning removed")
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canWarn && (
        <form
          className="inline-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim()) warn();
          }}
        >
          <TextField size="sm" placeholder="Reason (they see it)" value={reason} maxLength={512} onChange={(event) => setReason(event.target.value)} />
          <Button size="sm" type="submit" disabled={!reason.trim()}>
            Warn
          </Button>
        </form>
      )}
    </Section>
  );
}

function MuteSection({ detail, onChange }: { detail: StaffUserView; onChange: () => void }) {
  const canMute = useChat((s) => (s.staffPermissions & StaffPermission.MUTE) !== 0);
  const by = useChat((s) => (detail.mute ? s.users[detail.mute.by] : undefined));
  const [reason, setReason] = useState("");
  const [seconds, setSeconds] = useState("3600");
  if (!canMute) return null;
  const { user, mute } = detail;
  const run = (action: () => Promise<unknown>, done: string) =>
    attempt(async () => {
      await action();
      onChange();
    }, done);
  return (
    <Section
      title={mute ? "Muted" : "Mute in chat"}
      description="A muted account can sign in and read, but can't post, edit, react, type, start DMs, servers or threads, add friends, change its custom status or talk in calls."
    >
      {mute && (
        <div className="inline-row">
          <p className="settings-modal-desc">
            Muted by {nameOf(by)} {mute.until ? `until ${when(mute.until)}` : "until lifted"}
            {mute.reason && ` · ${mute.reason}`}
          </p>
          <Button size="sm" onClick={() => run(() => staffUnmuteUser(user.id), "mute lifted")}>
            Lift mute
          </Button>
        </div>
      )}
      <label className="chat-field">
        <span className="chat-field-label">Reason (they see it)</span>
        <TextField value={reason} maxLength={512} onChange={(event) => setReason(event.target.value)} />
      </label>
      <Select label="For" value={seconds} options={MUTE_FOR} onChange={setSeconds} />
      <div className="inline-row">
        <Button variant="primary" className="chat-danger-btn" onClick={() => run(() => staffMuteUser(user.id, { reason: reason.trim(), seconds: Number(seconds) }), `${user.username} muted`)}>
          {mute ? "Update mute" : "Mute"}
        </Button>
      </div>
    </Section>
  );
}

/** Their messages across chat, newest first, with delete and purge. */
function UserMessages({ user }: { user: ChatUser }) {
  const [messages, setMessages] = useState<StaffMessagePage["messages"] | null>(null);
  const [channels, setChannels] = useState<Record<number, StaffChannelRef>>({});
  const [hasMore, setHasMore] = useState(false);
  const [span, setSpan] = useState<PurgeWindow>("day");
  const users = useChat((s) => s.users);
  const known = useChat((s) => s.channels);
  const load = (before?: number) =>
    void fetchStaffMessages(user.id, before).then(
      (page) => {
        setMessages((list) => [...(before ? (list ?? []) : []), ...page.messages]);
        setChannels((map) => ({ ...(before ? map : {}), ...Object.fromEntries(page.channels.map((c) => [c.id, c])) }));
        setHasMore(page.hasMore);
      },
      (error: unknown) => {
        notify(error, true);
        setMessages([]);
      },
    );
  useEffect(() => load(), [user.id]);
  const others = (ref: StaffChannelRef) =>
    ref.recipientIds
      .filter((id) => id !== user.id)
      .map((id) => nameOf(users[id]))
      .join(", ") || "nobody";
  const where = (ref: StaffChannelRef | undefined) =>
    !ref
      ? "a deleted channel"
      : ref.guildId !== null
        ? `#${ref.name} in ${ref.guildName}`
        : ref.type === ChannelType.DM
          ? `DM with ${others(ref)}`
          : `group DM${ref.name ? ` “${ref.name}”` : ""} with ${others(ref)}`;
  const remove = (m: Message) =>
    void confirmAction({ title: "Delete this message?", body: "It's removed for everyone in the conversation, with its files.", confirmLabel: "Delete" }).then(
      (ok) =>
        ok &&
        attempt(async () => {
          await staffDeleteMessage(m.channelId, m.id);
          setMessages((list) => list?.filter((x) => x.id !== m.id) ?? null);
        }, "message deleted"),
    );
  const purge = () => {
    const label = PURGE_OPTIONS.find((o) => o.value === span)!.label.toLowerCase();
    void promptText({
      title: `Purge ${nameOf(user)}'s messages`,
      body: `Everything they wrote (${label}) in every server, DM and group DM is deleted for everyone, files too. This can't be undone.`,
      label: "Reason (optional, for the audit log)",
      confirmLabel: "Purge",
      maxLength: 512,
    }).then(
      (reason) =>
        reason !== null &&
        attempt(async () => {
          const count = await staffPurgeMessages(user.id, span, reason);
          notify(`deleted ${count} message${count === 1 ? "" : "s"} by ${user.username}`);
          load();
        }),
    );
  };
  return (
    <>
      <Section title="Purge" description="Deletes their own messages (not system messages about them) from the time you pick, across all of chat.">
        <div className="inline-row">
          <Select label="From" value={span} options={PURGE_OPTIONS} onChange={setSpan} />
          <Button variant="primary" className="chat-danger-btn" onClick={purge}>
            Purge messages
          </Button>
        </div>
      </Section>
      {messages === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : messages.length === 0 ? (
        <p className="settings-modal-desc">No messages.</p>
      ) : (
        <ul className="mod-cards">
          {messages.map((m) => {
            const open = known[m.channelId];
            return (
              <li key={m.id} className="mod-card">
                <div className="mod-card-head">
                  <span className="admin-text">
                    <strong>{where(channels[m.channelId])}</strong>
                    <small>
                      {when(m.createdAt)}
                      {m.editedAt ? " · edited" : ""}
                    </small>
                  </span>
                </div>
                <blockquote className="mod-card-quote">
                  {plain(m.content) || <em>no text</em>}
                  {m.poll && <small> · poll: {m.poll.question}</small>}
                  {m.attachments.length > 0 && <small> · {m.attachments.length} attachment(s)</small>}
                </blockquote>
                <div className="mod-card-actions">
                  {open && (
                    <Button
                      size="sm"
                      onClick={() => {
                        closeDialog();
                        jumpToMessage(m.channelId, m.id, open.guildId ?? "dm");
                      }}
                    >
                      Go to message
                    </Button>
                  )}
                  <span className="mod-card-spacer" />
                  <Button size="sm" onClick={() => remove(m)}>
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && messages && (
        <Button size="sm" onClick={() => load(messages.at(-1)?.id)}>
          Load older
        </Button>
      )}
    </>
  );
}

// ---- device and network bans ----

function NetworkBanRow({ ban, onRemoved, onUser }: { ban: NetworkBan; onRemoved: () => void; onUser?: (id: number) => void }) {
  const user = useChat((s) => s.users[ban.userId]);
  const by = useChat((s) => s.users[ban.by]);
  const canRemove = useChat((s) => (s.staffPermissions & StaffPermission.NETWORK_BANS) !== 0) && ban.guildId === null;
  return (
    <li className="admin-row">
      <span className="admin-text">
        <strong>
          {ban.kind === "ip" ? "Network" : "Device"} of {nameOf(user)}
          {ban.guildId !== null && " (one server only)"}
        </strong>
        <small>
          by {nameOf(by)} {when(ban.createdAt)} · {ban.expiresAt ? `ends ${when(ban.expiresAt)}` : "until lifted"}
          {ban.reason && ` · ${ban.reason}`}
        </small>
      </span>
      {onUser && <IconButton icon="user" label="Look up account" size="sm" onClick={() => onUser(ban.userId)} />}
      {canRemove && (
        <IconButton
          icon="trash"
          label="Lift this ban"
          size="sm"
          onClick={() =>
            attempt(async () => {
              await removeNetworkBan(ban.id);
              onRemoved();
            }, "ban lifted")
          }
        />
      )}
    </li>
  );
}

function NetworkBans({ onUser }: { onUser: (id: number) => void }) {
  const [bans, setBans] = useState<NetworkBan[] | null>(null);
  const load = () => void fetchNetworkBans().then(setBans, () => setBans([]));
  useEffect(load, []);
  return (
    <>
      <h2 className="settings-modal-h">Device & Network Bans</h2>
      <p className="settings-modal-desc">
        Chat-wide bans. Devices are a random ID each browser keeps; networks are IP addresses. Both are stored as salted hashes, so nobody can read the address back. Network bans end after a week because many people can share one IP.
      </p>
      {bans === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : bans.length === 0 ? (
        <p className="settings-modal-desc">No device or network bans.</p>
      ) : (
        <ul className="admin-list">
          {bans.map((b) => (
            <NetworkBanRow key={b.id} ban={b} onRemoved={load} onUser={onUser} />
          ))}
        </ul>
      )}
    </>
  );
}

// ---- servers ----

function Servers({ onUser }: { onUser: (id: number) => void }) {
  const [query, setQuery] = useState("");
  const [guilds, setGuilds] = useState<StaffGuild[] | null>(null);
  const users = useChat((s) => s.users);
  const search = () => void searchStaffGuilds(query.trim()).then(setGuilds, () => setGuilds([]));
  useEffect(() => {
    const timer = setTimeout(search, 200);
    return () => clearTimeout(timer);
  }, [query]);
  return (
    <>
      <h2 className="settings-modal-h">Servers</h2>
      <TextField icon="search" size="sm" placeholder="server name" value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="admin-list">
        {guilds?.map((g) => (
          <li key={g.id} className="admin-row">
            <span className="admin-text">
              <strong>{g.name}</strong>
              <small>
                {g.memberCount} member(s) · made {new Date(g.createdAt).toLocaleDateString()}
              </small>
            </span>
            <UserChip user={users[g.ownerId]} onClick={() => onUser(g.ownerId)} />
            <IconButton
              icon="trash"
              label={`Delete ${g.name}`}
              size="sm"
              onClick={() =>
                void promptText({ title: `Delete ${g.name}`, body: "Every channel, message and file in it goes, for good. Say why (the audit log keeps it).", label: "Reason", confirmLabel: "Delete Server", maxLength: 512 }).then(
                  (reason) =>
                    reason &&
                    attempt(async () => {
                      await staffDeleteGuild(g.id, reason);
                      search();
                    }, "server deleted"),
                )
              }
            />
          </li>
        ))}
      </ul>
    </>
  );
}

// ---- audit log ----

const STAFF_ACTIONS: Record<string, string> = {
  suspend: "suspended",
  unsuspend: "lifted the suspension of",
  network_ban: "banned the devices/networks of",
  network_unban: "lifted device/network bans of",
  report_resolve: "closed a report",
  report_context: "read the conversation around a report",
  message_delete: "deleted a message by",
  guild_delete: "deleted a server",
  staff_update: "changed the staff permissions of",
  warn: "warned",
  unwarn: "removed a warning from",
  mute: "muted",
  unmute: "lifted the mute of",
  messages_view: "read the messages of",
  message_purge: "purged messages by",
};

function Audit({ onUser }: { onUser: (id: number) => void }) {
  const [entries, setEntries] = useState<StaffAuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const users = useChat((s) => s.users);
  useEffect(() => {
    void fetchStaffAudit().then((list) => {
      setEntries(list);
      setMore(list.length === 50);
    });
  }, []);
  const loadMore = () =>
    void fetchStaffAudit(entries?.at(-1)?.id).then((list) => {
      setEntries((current) => [...(current ?? []), ...list]);
      setMore(list.length === 50);
    });
  return (
    <>
      <h2 className="settings-modal-h">Audit Log</h2>
      {entries === null ? (
        <p className="settings-modal-desc">loading…</p>
      ) : entries.length === 0 ? (
        <p className="settings-modal-desc">Nothing yet.</p>
      ) : (
        <ul className="admin-list">
          {entries.map((e) => (
            <li key={e.id} className="admin-row mod-audit-row">
              <Avatar user={users[e.actorId]} size={32} />
              <span className="admin-text">
                <strong>
                  {nameOf(users[e.actorId])} {STAFF_ACTIONS[e.action] ?? e.action}{" "}
                  {e.targetType === "user" && (
                    <button type="button" className="msg-system-link" onClick={() => onUser(Number(e.targetId))}>
                      {nameOf(users[Number(e.targetId)])}
                    </button>
                  )}
                  {e.targetType === "guild" && String(e.changes.name ?? "")}
                </strong>
                <small>
                  {when(e.createdAt)}
                  {e.reason && ` · ${e.reason}`}
                </small>
              </span>
            </li>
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

function ChatFeaturesSection() {
  const features = useChat((s) => s.features);
  return (
    <>
      <h2 className="settings-modal-h">Chat Features</h2>
      <p className="settings-modal-desc">These switches apply to everyone, including staff, and take effect right away.</p>
      <ul className="mod-cards">
        {CHAT_FEATURE_INFO.map((info) => (
          <li className="mod-card" key={info.name}>
            <SwitchRow
              label={info.label}
              hint={info.description}
              checked={features[info.name]}
              onChange={(enabled) => {
                const changes: Partial<ChatFeatures> = { [info.name]: enabled };
                attempt(() => updateChatFeatures(changes));
              }}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

// ---- the staff team ----

function Team() {
  const mine = useChat((s) => s.staffPermissions);
  const meId = useChat((s) => s.me?.id ?? 0);
  const [team, setTeam] = useState<StaffMember[] | null>(null);
  const [adding, setAdding] = useState("");
  const load = () => void fetchStaffMembers().then(setTeam, (error: unknown) => notify(error, true));
  useEffect(load, []);
  const set = (userId: number, permissions: number) =>
    attempt(async () => {
      await setStaffPermissions(userId, permissions);
      load();
    });
  const add = () =>
    attempt(async () => {
      const name = adding.trim().replace(/^@/, "").toLowerCase();
      const found = (await searchStaffUsers(name)).find((r) => r.user.username === name);
      if (!found) throw new Error(`no account called ${name}`);
      await setStaffPermissions(found.user.id, StaffPermission.REPORTS & mine);
      setAdding("");
      load();
    }, "added to staff");
  return (
    <>
      <h2 className="settings-modal-h">Staff</h2>
      <p className="settings-modal-desc">
        Owners come from BREEZE_OWNERS on the server and have everything. Everyone else gets the permissions ticked here, and can only hand out ones they have.
      </p>
      <form
        className="inline-row"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <TextField size="sm" placeholder="username to add" value={adding} onChange={(event) => setAdding(event.target.value)} />
        <Button size="sm" type="submit" disabled={!adding.trim() || !(mine & StaffPermission.REPORTS)}>
          Add
        </Button>
      </form>
      <ul className="mod-cards">
        {team?.map((member) => (
          <li key={member.user.id} className="mod-card">
            <div className="mod-card-head">
              <Avatar user={member.user} size={32} />
              <span className="admin-text">
                <strong>{nameOf(member.user)}</strong>
                <small>{member.owner ? "owner" : member.user.username}</small>
              </span>
              {!member.owner && member.user.id !== meId && (
                <Button size="sm" variant="plain" onClick={() => set(member.user.id, member.permissions & ~mine)}>
                  Remove
                </Button>
              )}
            </div>
            {!member.owner &&
              STAFF_PERMISSION_INFO.map((info) => {
                const bit = StaffPermission[info.name];
                return (
                  <SwitchRow
                    key={info.name}
                    label={info.label}
                    hint={info.description}
                    checked={(member.permissions & bit) !== 0}
                    disabled={!(mine & bit) || member.user.id === meId}
                    onChange={(on) => set(member.user.id, on ? member.permissions | bit : member.permissions & ~bit)}
                  />
                );
              })}
          </li>
        ))}
      </ul>
    </>
  );
}
