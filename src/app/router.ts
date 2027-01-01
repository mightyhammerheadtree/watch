// A small hash router. Hash routes work at the server root, inside the
// about:blank/blob launcher iframe and at a deep CDN path (…/index.svg), where
// path routing would break, so nothing here touches history.pushState.
import { useMemo, useSyncExternalStore } from "react";

export const SETTINGS_SECTIONS = ["account", "general", "appearance", "cloaking", "panic", "proxy", "credits"] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

// Music pages: an album or artist from the catalogue, or one of your playlists
// ("liked" is the liked songs playlist).
export const MUSIC_VIEWS = ["album", "artist", "playlist"] as const;
export type MusicView = (typeof MUSIC_VIEWS)[number];

export type Route =
  | { name: "home" }
  | { name: "games" }
  | { name: "movies"; type?: "movie" | "tv"; id?: string }
  | { name: "manga"; source?: "dex" | "pill"; id?: string; chapter?: string }
  | { name: "music"; view?: MusicView; id?: string }
  | { name: "browser" }
  | { name: "chat"; space?: string; channel?: string; message?: string; invite?: string }
  | { name: "settings"; section: SettingsSection };

const oneOf = <T extends string>(values: readonly T[], value: string | undefined): value is T =>
  value !== undefined && (values as readonly string[]).includes(value);

// A hand-typed hash can hold a broken escape; keep the raw text rather than throw.
function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// Unknown routes go home. Optional segments are only kept when every segment
// before them is valid, so a bad type or source never carries a stray id.
export function parseRoute(hash: string): Route {
  const [name, ...rest] = hash.replace(/^#/, "").split("/").filter(Boolean).map(decode);
  switch (name) {
    case "games":
      return { name: "games" };
    case "browser":
      return { name: "browser" };
    case "movies": {
      const [type, id] = rest;
      if (!oneOf(["movie", "tv"] as const, type)) return { name: "movies" };
      return id ? { name: "movies", type, id } : { name: "movies", type };
    }
    case "manga": {
      const [source, id, chapter] = rest;
      if (!oneOf(["dex", "pill"] as const, source)) return { name: "manga" };
      if (!id) return { name: "manga", source };
      return chapter ? { name: "manga", source, id, chapter } : { name: "manga", source, id };
    }
    case "music": {
      const [view, id] = rest;
      return oneOf(MUSIC_VIEWS, view) && id ? { name: "music", view, id } : { name: "music" };
    }
    case "settings": {
      const [section] = rest;
      return { name: "settings", section: oneOf(SETTINGS_SECTIONS, section) ? section : "general" };
    }
    case "chat": {
      const [space, channel, message] = rest;
      if (space === "invite" && channel) return { name: "chat", invite: channel };
      if (!space) return { name: "chat" };
      if (space !== "dm" && !/^\d+$/.test(space)) return { name: "home" };
      if (!channel) return { name: "chat", space };
      // A message link (Copy Message Link) opens the channel at that message.
      return message && /^\d+$/.test(message) ? { name: "chat", space, channel, message } : { name: "chat", space, channel };
    }
    default:
      return { name: "home" };
  }
}

export function formatRoute(route: Route): string {
  const parts: (string | undefined)[] = [];
  switch (route.name) {
    case "home":
      break;
    case "movies":
      parts.push("movies", route.type, route.type && route.id);
      break;
    case "manga":
      parts.push("manga", route.source, route.source && route.id, route.source && route.id && route.chapter);
      break;
    case "music":
      parts.push("music", route.view && route.id && route.view, route.view && route.id);
      break;
    case "chat":
      parts.push("chat", route.invite ? "invite" : route.space, route.invite, route.channel, route.channel && route.message);
      break;
    case "settings":
      parts.push("settings", route.section);
      break;
    default:
      parts.push(route.name);
  }
  return "#/" + parts.filter((part): part is string => Boolean(part)).map(encodeURIComponent).join("/");
}

export function navigate(route: Route): void {
  const hash = formatRoute(route);
  // "" and "#/" are both home; don't add a history entry for the same page.
  if (location.hash === hash || (hash === "#/" && !location.hash)) return;
  location.hash = hash;
}

function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

const readHash = () => location.hash;

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, readHash);
  return useMemo(() => parseRoute(hash), [hash]);
}

// Settings opens as a dialog over the page you were on, so the page under
// #/settings/… is the last route that was not settings (home on a fresh load).
// Remembered here, in memory only, as the route is rendered.
let pageBehindSettings: Route = { name: "home" };
let lastSection: SettingsSection = "general";
// Set when openSettings pushed the settings entry itself: history.length right
// after that push. Null for a deep link or a hand-typed hash.
let pushedAtLength: number | null = null;

// Idempotent for a given route, so calling it from render (StrictMode renders
// twice) is safe.
export function pageRouteOf(route: Route): Route {
  if (route.name !== "settings") {
    pageBehindSettings = route;
    // Settings is closed (or was left with Back), so its push is spent.
    pushedAtLength = null;
    return route;
  }
  lastSection = route.section;
  return pageBehindSettings;
}

/** Opens settings on the section last shown this visit, as the legacy dialog did. */
export function openSettings(section: SettingsSection = lastSection): void {
  const before = location.hash;
  navigate({ name: "settings", section });
  pushedAtLength = location.hash !== before ? history.length : null;
}

/** Switches section without adding a history entry per tab. */
export function showSettingsSection(section: SettingsSection): void {
  location.replace(formatRoute({ name: "settings", section }));
}

// Closing leaves history as it was before settings opened. When openSettings
// pushed the entry, and nothing has been added since, Back pops it. A proxied
// page that navigated while settings was open adds its own entries to the
// joint session history (history.length grows), and Back would then step that
// frame instead, so then — and for a deep link, which has no entry of ours to
// pop — the settings entry is replaced by the page it covered.
export function closeSettings(): void {
  if (pushedAtLength !== null && history.length === pushedAtLength) {
    pushedAtLength = null;
    history.back();
    return;
  }
  pushedAtLength = null;
  location.replace(formatRoute(pageBehindSettings));
}

export function resetForTests(): void {
  pageBehindSettings = { name: "home" };
  lastSection = "general";
  pushedAtLength = null;
}
