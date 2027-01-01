// Builds assets/icons/discord/sprite.svg from Discord's own icon set.
// Every glyph comes from scripts/discord-icons.json, keyed by the Discord
// component name: the icons holt (github.com/y9x/holt, main/src/pages/chat)
// ripped verbatim from Discord's web bundle, plus the ones taken from the
// bundle itself (`module` is the webpack module id). Symbol ids below are the
// short names the markup refers to; colour comes from the text colour
// (currentColor). Run: npm run build:icons
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LIBRARY = JSON.parse(readFileSync(join(root, "scripts/discord-icons.json"), "utf8"));

// sprite id -> Discord icon
const ICONS = {
  "arrow-left": "ArrowLargeLeftIcon",
  "arrow-right": "ArrowLargeRightIcon",
  "at-sign": "AtIcon",
  "bell": "BellIcon",
  "bell-off": "BellSlashIcon",
  "bookmark": "BookmarkIcon",
  "check": "CheckmarkLargeIcon",
  "chevron-down": "ChevronSmallDownIcon",
  "chevron-right": "ChevronSmallRightIcon",
  "clapperboard": "ClapperboardIcon",
  "connection-bad": "ConnectionBadIcon",
  "copy": "CopyIcon",
  "crown": "CrownIcon",
  "discord": "ClydeIcon",
  "download": "DownloadIcon",
  "file": "FileIcon",
  "flag": "FlagIcon",
  "gamepad-2": "GameControllerIcon",
  "globe": "GlobeEarthIcon",
  "hash": "TextIcon",
  "headphones": "HeadphonesIcon",
  "headphones-off": "HeadphonesSlashIcon",
  "heart": "HeartIcon",
  "house": "HomeIcon",
  "image": "ImageIcon",
  "inbox": "InboxIcon",
  "link": "LinkIcon",
  "lock": "LockIcon",
  "log-out": "DoorExitIcon",
  "lyrics": "MicrophoneIcon",
  "maximize": "FullscreenEnterIcon",
  "megaphone": "AnnouncementsIcon",
  "menu": "MenuIcon",
  "message-circle": "ChatIcon",
  "mic": "MicrophoneIcon",
  "mic-off": "MicrophoneSlashIcon",
  "minimize": "FullscreenExitIcon",
  "monitor": "ScreenArrowIcon",
  "more": "MoreHorizontalIcon",
  "music": "MusicIcon",
  "palette": "PaintPaletteIcon",
  "panel-left": "PanelOpenIcon",
  "paperclip": "AttachmentIcon",
  "pause": "PauseIcon",
  "pencil": "PencilIcon",
  "phone": "PhoneCallIcon",
  "phone-off": "PhoneHangUpIcon",
  "pin": "PinIcon",
  "pip": "WindowTopIcon",
  "play": "PlayIcon",
  "plus": "PlusMediumIcon",
  "poll": "PollsIcon",
  "queue": "ListBulletsIcon",
  // Discord has no repeat glyphs; its two refresh arrows stand in, and the
  // single arrow marks repeat-one
  "repeat": "RefreshIcon",
  "repeat-one": "RetryIcon",
  "reply": "ArrowAngleLeftUpIcon",
  "rotate-cw": "RetryIcon",
  "search": "MagnifyingGlassIcon",
  "send": "SendMessageIcon",
  "settings": "SettingsIcon",
  "shield": "ShieldIcon",
  // nor a shuffle glyph
  "shuffle": "ArrowsLeftRightIcon",
  // previous / next track; the 10s seek buttons are the -10 pair
  "skip-back": "DoubleChevronSmallLeftIcon",
  "skip-forward": "DoubleChevronSmallRightIcon",
  "skip-back-10": "SkipBackwardIcon",
  "skip-forward-10": "SkipForwardIcon",
  "sliders-horizontal": "FiltersHorizontalIcon",
  "slash": "SlashIcon",
  "smile": "ReactionIcon",
  "spoiler": "SpoilerIcon",
  "subtitles": "ClosedCaptionsIcon",
  "sushi": "BookIcon",
  "thread": "ThreadIcon",
  "trash": "TrashIcon",
  "triangle-alert": "WarningIcon",
  "user": "UserIcon",
  "user-plus": "UserPlusIcon",
  "users": "GroupIcon",
  "venetian-mask": "EmojiDisguisedFaceIcon",
  "video": "VideoIcon",
  "video-off": "VideoSlashIcon",
  "volume-high": "VoiceNormalIcon",
  "volume-off": "VoiceXIcon",
  "wifi": "ConnectionFineIcon",
  "x": "XSmallIcon",
};

const path = ({ d, evenodd, transform }) =>
  `<path d="${d}" fill="currentColor"${evenodd ? ' fill-rule="evenodd" clip-rule="evenodd"' : ""}${transform ? ` transform="${transform}"` : ""}/>`;

// Glyphs drawn smaller than their neighbours inside the 24×24 box, framed tighter so they read at
// the same size. Discord's ChatIcon is a 20-unit bubble beside the 22-unit globe in the island.
const VIEWBOX = {
  "message-circle": "0.25 0.65 22.7 22.7",
};

const symbols = Object.entries(ICONS).map(([id, name]) => {
  const icon = LIBRARY[name];
  if (!icon) throw new Error(`${id}: ${name} is not in scripts/discord-icons.json`);
  return `<symbol id="${id}" viewBox="${VIEWBOX[id] ?? icon.viewBox ?? "0 0 24 24"}">${icon.paths.map(path).join("")}</symbol>`;
});

const out = join(root, "assets/icons/discord/sprite.svg");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`);
console.log(`wrote ${symbols.length} icons to ${out}`);
