import { asset } from "../lib/asset";
import "./ui.css";

export const ICON_NAMES = [
  "arrow-left", "arrow-right", "bell", "bookmark", "check", "chevron-down", "chevron-right", "clapperboard",
  "discord", "download", "gamepad-2", "globe", "heart", "house", "lyrics", "maximize", "menu", "minimize",
  "more", "music", "palette", "panel-left", "pause", "pip", "play", "plus", "queue", "repeat", "repeat-one",
  "rotate-cw", "search", "settings", "shuffle", "skip-back", "skip-forward", "skip-back-10", "skip-forward-10",
  "sliders-horizontal", "subtitles", "sushi", "trash", "triangle-alert", "user", "venetian-mask", "volume-high",
  "volume-off", "wifi", "x",
  // chat
  "message-circle", "hash", "mic", "mic-off", "headphones", "headphones-off", "video", "video-off", "monitor", "connection-bad",
  "phone-off", "smile", "reply", "pencil", "pin", "at-sign", "users", "user-plus", "crown", "link", "paperclip",
  "copy", "log-out", "thread", "shield", "lock", "bell-off", "image", "file", "megaphone", "send", "inbox", "flag", "poll", "phone",
  "spoiler", "slash",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

type IconProps = { name: IconName; size?: number; className?: string };

export function Icon({ name, size, className }: IconProps) {
  const cls = ["icon", className ?? ""].filter(Boolean).join(" ");
  return (
    <svg
      className={cls}
      aria-hidden="true"
      focusable="false"
      style={size ? { width: size, height: size } : undefined}
    >
      <use href={`${asset("assets/icons/discord/sprite.svg")}#${name}`} />
    </svg>
  );
}
