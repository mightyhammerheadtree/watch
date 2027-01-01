// Small pieces every part of the chat draws: avatars with a status dot, the
// name a user goes by, role colours. Pure: they take data, never read stores.
import type { ChatUser, Member, Status } from "../../lib/chat-protocol";
import { Switch } from "../../ui/Switch";
import { breezeApi } from "../../lib/globals";
import "./common.css";

/** Root-relative api paths (avatars, attachments, icons) to a loadable url. */
export const apiUrl = (path: string | null | undefined): string => (path ? breezeApi(path) : "");

/** The name shown for a user: guild nickname, then display name, then username. */
export const nameOf = (user: Pick<ChatUser, "username" | "displayName"> | undefined, member?: Pick<Member, "nick"> | null): string =>
  member?.nick || user?.displayName || user?.username || "Unknown user";

/** A role colour (0xRRGGBB, 0 for none) as css, or undefined for the default text colour. */
export const roleColor = (color: number): string | undefined => (color ? `#${color.toString(16).padStart(6, "0")}` : undefined);

export const STATUS_LABEL: Record<Status, string> = { online: "Online", idle: "Idle", dnd: "Do Not Disturb", offline: "Offline" };

type AvatarProps = {
  user: Pick<ChatUser, "username" | "displayName" | "avatar"> | undefined;
  size?: number;
  /** Draws the presence dot in the corner. */
  status?: Status;
  /** A ring for someone talking in a call. */
  speaking?: boolean;
  className?: string;
};

// The picture, or the first letter on the accent when there is none.
export function Avatar({ user, size = 40, status, speaking, className }: AvatarProps) {
  const src = apiUrl(user?.avatar);
  const cls = ["chat-avatar", speaking ? "is-speaking" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <span className={cls} style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {src ? <img src={src} alt="" loading="lazy" draggable={false} /> : <span aria-hidden="true">{nameOf(user).slice(0, 1).toUpperCase()}</span>}
      {status && <span className={`chat-status is-${status}`} aria-label={STATUS_LABEL[status]} />}
    </span>
  );
}

/** A setting with a title, an optional explanation, and its switch. */
export function SwitchRow({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="chat-switch-row">
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <Switch label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}

/** A compact duration: "90s" stays seconds, then "5m", "2h", "3d". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86_400)}d`;
}
