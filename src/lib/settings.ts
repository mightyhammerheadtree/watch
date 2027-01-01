// Settings model: catalogues, defaults, validation, persistence, and helpers.
// Pure apart from the storage object handed in, so it runs under vitest.

export const SETTINGS_KEY = "breeze_settings";

// Read by b.appearance.js before first paint, so it must stay in step.
export const LEGACY_THEME_KEY = "breeze:theme";

export const SEARCH_ENGINE_NAMES: string[] = ["Google", "DuckDuckGo", "Bing", "Brave"];

// `swatch` is [dark accent, light accent] and only drives the picker preview;
// the real tokens live in assets/css/colors/<id>.css. A theme is an accent:
// surfaces are neutral in every theme.
export type Theme = { id: string; label: string; swatch: [string, string] };
export const THEMES: Theme[] = [
  { id: "default", label: "Default", swatch: ["#ffffff", "#111111"] },
  { id: "slate", label: "Slate", swatch: ["#a9b6c6", "#7d8ea6"] },
  { id: "ember", label: "Ember", swatch: ["#d9b89a", "#d4915f"] },
  { id: "moss", label: "Moss", swatch: ["#a9c2ad", "#7fa584"] },
  { id: "rose", label: "Rose", swatch: ["#e0a9bb", "#e07a9c"] },
  { id: "violet", label: "Violet", swatch: ["#b9a6e3", "#9a82e0"] },
  { id: "ocean", label: "Ocean", swatch: ["#94c6d9", "#5fb0d0"] },
  { id: "midnight", label: "Midnight", swatch: ["#9eb0e6", "#7a8fe0"] },
  { id: "crimson", label: "Crimson", swatch: ["#e39a9f", "#e0676f"] },
];

// The one accent with no stylesheet: b.appearance.js writes its tokens from
// the saved `accentColor` instead.
export const CUSTOM_THEME = "custom";

export const APPEARANCES: { id: string; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];

// `google` is the css2 `family` parameter. A null value means no Google Fonts
// request is needed because the font is bundled or supplied by the system.
// `stylesheet` is document-relative (never root-absolute) so it also loads from a deep CDN path.
// `weight` is the body text weight when it is not 400; the stylesheet must load it.
export type Font = { id: string; label: string; family: string; google: string | null; stylesheet?: string; weight?: number };
export const FONTS: Font[] = [
  { id: "lato", label: "Lato", family: '"Lato"', google: null },
  { id: "arial", label: "Arial", family: "Arial", google: null },
  { id: "inter", label: "Inter", family: '"Inter"', google: "Inter:wght@400;500;700" },
  { id: "lexend", label: "Lexend", family: '"Lexend"', google: "Lexend:wght@300..700", weight: 350 },
  { id: "google-sans", label: "Google Sans", family: '"Google Sans"', google: "Google+Sans:wght@400;500;600;700" },
  { id: "dm-sans", label: "DM Sans", family: '"DM Sans"', google: "DM+Sans:wght@400;500;700" },
  { id: "space-grotesk", label: "Space Grotesk", family: '"Space Grotesk"', google: "Space+Grotesk:wght@400;500;700" },
  { id: "nunito", label: "Nunito", family: '"Nunito"', google: "Nunito:wght@400;600;800" },
  { id: "poppins", label: "Poppins", family: '"Poppins"', google: "Poppins:wght@400;500;700" },
  { id: "ibm-plex-sans", label: "IBM Plex Sans", family: '"IBM Plex Sans"', google: "IBM+Plex+Sans:wght@400;500;700" },
  { id: "jetbrains-mono", label: "JetBrains Mono", family: '"JetBrains Mono"', google: "JetBrains+Mono:wght@400;500;700" },
  { id: "conduit-itc", label: "Conduit ITC", family: '"Conduit ITC"', google: null, stylesheet: "assets/fonts/conduit-itc/conduit-itc.css" },
  { id: "figtree", label: "Figtree", family: '"Figtree"', google: "Figtree:wght@400;500;600;700" },
  { id: "google-sans-rounded", label: "Google Sans Rounded", family: '"Google Sans Rounded"', google: null, stylesheet: "assets/fonts/google-sans-rounded/google-sans-rounded.css", weight: 450 },
];

// The one font outside the catalogue: any Google Fonts family, named by the
// saved `customFont`. Like the custom accent it has no FONTS entry.
export const CUSTOM_FONT = "custom";
export const CUSTOM_FONT_MAX = 50;

export const UI_SCALES: { id: string; label: string; percent: number }[] = [
  { id: "compact", label: "Compact", percent: 90 },
  { id: "default", label: "Default", percent: 100 },
  { id: "large", label: "Large", percent: 112.5 },
];

// A saved `background` is "" (none), this marker (the image b.background.js
// keeps in IndexedDB) or an image url.
export const BACKGROUND_UPLOAD = "upload";
export const BACKGROUND_DIM_MAX = 90;

export const LAUNCH_MODES: { id: string; label: string }[] = [
  { id: "off", label: "Off" },
  { id: "about:blank", label: "about:blank" },
  { id: "blob", label: "blob" },
];

const icon = (host: string) => `https://icons.duckduckgo.com/ip3/${host}.ico`;

export const CLOAK_PRESETS: { id: string; label: string; title: string; icon: string }[] = [
  { id: "classroom", label: "Google Classroom", title: "Classes", icon: icon("classroom.google.com") },
  { id: "docs", label: "Google Docs", title: "Google Docs", icon: icon("docs.google.com") },
  { id: "drive", label: "Google Drive", title: "My Drive - Google Drive", icon: icon("drive.google.com") },
  { id: "google", label: "Google", title: "Google", icon: icon("google.com") },
  { id: "canvas", label: "Canvas", title: "Dashboard", icon: icon("instructure.com") },
  { id: "schoology", label: "Schoology", title: "Home | Schoology", icon: icon("schoology.com") },
  { id: "clever", label: "Clever", title: "Clever | Portal", icon: icon("clever.com") },
  { id: "khan", label: "Khan Academy", title: "Dashboard | Khan Academy", icon: icon("khanacademy.org") },
  { id: "desmos", label: "Desmos", title: "Desmos | Graphing Calculator", icon: icon("desmos.com") },
  { id: "wikipedia", label: "Wikipedia", title: "Wikipedia", icon: icon("wikipedia.org") },
];

// The wisp transport the proxy fetches through (Settings > Proxy > Transport).
// Each id names a vendored module: assets/vendor/<id>-transport.mjs for the 2.x
// engine, assets/legacy/<id>.mjs for Scramjet 1.1.0.
export type Transport = "epoxy" | "libcurl";
export const TRANSPORTS: { id: Transport; label: string }[] = [
  { id: "epoxy", label: "Epoxy" },
  { id: "libcurl", label: "libcurl" },
];

// Where network traffic goes in the static build (Settings > Proxy > Network).
// There is no hosted Breeze server to relay through: "wisp" speaks Wisp over a
// public websocket relay, "wisp-pulsar" carries that same Wisp websocket over
// a Pulsar WebRTC tunnel, and "pulsar" sends raw TCP over Pulsar with libcurl
// doing TLS. "auto" probes Wisp first and falls back to Pulsar.
export type NetworkBackend = "auto" | "wisp" | "wisp-pulsar" | "pulsar";
export const NETWORK_BACKENDS: { id: NetworkBackend; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "wisp", label: "Wisp" },
  { id: "wisp-pulsar", label: "Wisp over Pulsar" },
  { id: "pulsar", label: "Pulsar" },
];

// `v` is the settings schema version. v2 is the React redesign: it adds
// `railPinned` (the removed sidebar's pinned mode, still stored but unused
// since the island replaced the sidebar). Lexend stays the default font, as on the legacy site.
export const DEFAULT_SETTINGS = {
  v: 2,
  railPinned: false,
  searchEngine: "Google",
  wispServer: "",
  // Static-build networking (see NETWORK_BACKENDS above).
  networkBackend: "auto" as NetworkBackend,
  // Blank uses the public Pulsar server (src/lib/pulsar.ts). A value is a host
  // or host:port of a Pulsar server to tunnel through instead.
  pulsarServer: "",
  // The visitor's own TMDB v3 API key, kept only in this browser. The static
  // movies pages call TMDB directly with it; there is no server key to borrow.
  tmdbKey: "",
  cloakTitle: "",
  cloakIcon: "",
  launchMode: "off",
  cloakOnBlur: false,
  confirmLeave: false,
  // Read by b.glyphs.js before first paint, so it must stay in step.
  disguiseText: true,
  panicKey: "",
  panicUrl: "https://classroom.google.com",
  theme: "default",
  accentColor: "#7c9cff",
  appearance: "dark",
  glass: false,
  font: "lexend",
  customFont: "",
  uiScale: "default",
  animations: true,
  showGrid: true,
  background: "",
  backgroundDim: 40,
  proxyGames: true,
  // Runs the browser on Scramjet 1.1.0 (assets/legacy/) instead of 2.x.
  legacyProxy: false,
  // The wisp transport both engines fetch through; one of TRANSPORTS.
  transport: "epoxy" as Transport,
  // Pop-ups and new-window links from proxied pages open as breeze tabs
  // instead of real browser windows. Off: they open as real windows.
  catchPopups: false,
  // Ad/tracker requests and popup ads are blocked in proxied pages and
  // games (src/lib/adblock.ts), on top of Sapphire's uBlock. On by default.
  blockAds: true,
  // The now playing controls in the island, while music is queued.
  musicIsland: true,
  // Closing the browser leaves its tabs open (and running) instead of ending them.
  holdTabs: false,
  // Falling snow over the app and a Santa hat on the logo and the home title.
  christmasMode: true,
};

const MODIFIER_KEYS: string[] = ["Control", "Shift", "Alt", "Meta"];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function oneOf(list: { id: string }[], value: unknown, fallback: string): string {
  return list.some((entry) => entry.id === value) ? (value as string) : fallback;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function accentColor(value: unknown): string {
  const colour = text(value).toLowerCase();
  return /^#[0-9a-f]{6}$/.test(colour) ? colour : DEFAULT_SETTINGS.accentColor;
}

// The name goes into a stylesheet url and a CSS font stack, so only letters,
// digits and single spaces pass. Anything else is "" (no custom font).
export function customFontFamily(value: unknown): string {
  const name = text(value).replace(/\s+/g, " ");
  return name.length <= CUSTOM_FONT_MAX && /^[A-Za-z0-9 ]+$/.test(name) ? name : "";
}

function backgroundChoice(value: unknown): string {
  const choice = text(value);
  return choice === BACKGROUND_UPLOAD || isHttpUrl(choice) ? choice : "";
}

// Percent of the page colour laid over the image, so text stays readable.
function backgroundDim(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SETTINGS.backgroundDim;
  return Math.min(BACKGROUND_DIM_MAX, Math.max(0, Math.round(value)));
}

export function isValidWispUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "ws:" || protocol === "wss:";
  } catch {
    return false;
  }
}

// A Pulsar server setting: a bare host, an IPv4 address, or host:port. Anything
// with a scheme, a path or spaces is not a Pulsar address and falls back to "".
export function pulsarServerChoice(value: unknown): string {
  const choice = text(value);
  if (!choice || /[\s/:?#[\]@]/.test(choice.replace(/:\d+$/, ""))) return "";
  const host = choice.replace(/:\d+$/, "");
  if (!/^[A-Za-z0-9.-]+$/.test(host)) return "";
  const port = /:(\d+)$/.exec(choice)?.[1];
  if (port && (Number(port) < 1 || Number(port) > 65535)) return "";
  return choice;
}

// A TMDB key is an opaque token from themoviedb.org; it is stored as typed
// (trimmed only), capped so a pasted paragraph cannot bloat localStorage.
export function tmdbKeyChoice(value: unknown): string {
  const key = text(value);
  return key.length <= 512 && !/\s/.test(key) ? key : "";
}

// Earlier builds stored a plain aboutBlank switch before launch modes existed.
function legacyLaunchMode(input: Record<string, unknown>): unknown {
  if (input.launchMode !== undefined) return input.launchMode;
  return input.aboutBlank === true ? "about:blank" : DEFAULT_SETTINGS.launchMode;
}

export type Settings = typeof DEFAULT_SETTINGS & { v: 2; railPinned: boolean };

export function sanitizeSettings(raw: unknown): Settings {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const wispServer = text(input.wispServer);
  const cloakIcon = text(input.cloakIcon);
  const panicUrl = text(input.panicUrl);

  return {
    v: 2,
    railPinned: bool(input.railPinned, DEFAULT_SETTINGS.railPinned),
    searchEngine: SEARCH_ENGINE_NAMES.includes(input.searchEngine as string)
      ? (input.searchEngine as string)
      : DEFAULT_SETTINGS.searchEngine,
    wispServer: isValidWispUrl(wispServer) ? wispServer : "",
    networkBackend:
      NETWORK_BACKENDS.find((entry) => entry.id === input.networkBackend)?.id ?? DEFAULT_SETTINGS.networkBackend,
    pulsarServer: pulsarServerChoice(input.pulsarServer),
    tmdbKey: tmdbKeyChoice(input.tmdbKey),
    cloakTitle: text(input.cloakTitle),
    cloakIcon: isHttpUrl(cloakIcon) ? cloakIcon : "",
    launchMode: oneOf(LAUNCH_MODES, legacyLaunchMode(input), DEFAULT_SETTINGS.launchMode),
    cloakOnBlur: bool(input.cloakOnBlur, DEFAULT_SETTINGS.cloakOnBlur),
    confirmLeave: bool(input.confirmLeave, DEFAULT_SETTINGS.confirmLeave),
    disguiseText: bool(input.disguiseText, DEFAULT_SETTINGS.disguiseText),
    panicKey: text(input.panicKey),
    panicUrl: isHttpUrl(panicUrl) ? panicUrl : DEFAULT_SETTINGS.panicUrl,
    theme: input.theme === CUSTOM_THEME ? CUSTOM_THEME : oneOf(THEMES, input.theme, DEFAULT_SETTINGS.theme),
    accentColor: accentColor(input.accentColor),
    appearance: oneOf(APPEARANCES, input.appearance, DEFAULT_SETTINGS.appearance),
    glass: bool(input.glass, DEFAULT_SETTINGS.glass),
    font: input.font === CUSTOM_FONT ? CUSTOM_FONT : oneOf(FONTS, input.font, DEFAULT_SETTINGS.font),
    customFont: customFontFamily(input.customFont),
    uiScale: oneOf(UI_SCALES, input.uiScale, DEFAULT_SETTINGS.uiScale),
    animations: bool(input.animations, DEFAULT_SETTINGS.animations),
    showGrid: bool(input.showGrid, DEFAULT_SETTINGS.showGrid),
    background: backgroundChoice(input.background),
    backgroundDim: backgroundDim(input.backgroundDim),
    proxyGames: bool(input.proxyGames, DEFAULT_SETTINGS.proxyGames),
    legacyProxy: bool(input.legacyProxy, DEFAULT_SETTINGS.legacyProxy),
    transport: TRANSPORTS.find((entry) => entry.id === input.transport)?.id ?? DEFAULT_SETTINGS.transport,
    catchPopups: bool(input.catchPopups, DEFAULT_SETTINGS.catchPopups),
    blockAds: bool(input.blockAds, DEFAULT_SETTINGS.blockAds),
    musicIsland: bool(input.musicIsland, DEFAULT_SETTINGS.musicIsland),
    holdTabs: bool(input.holdTabs, DEFAULT_SETTINGS.holdTabs),
    christmasMode: bool(input.christmasMode, DEFAULT_SETTINGS.christmasMode),
  };
}

export type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

export function loadSettings(storage: SettingsStorage): Settings {
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse(storage.getItem(SETTINGS_KEY) || "{}") as Record<string, unknown>;
  } catch {
    stored = {};
  }
  if (!stored || typeof stored !== "object") stored = {};
  if (!stored.theme) {
    try {
      stored.theme = storage.getItem(LEGACY_THEME_KEY);
    } catch {
      // storage that throws on read is the same as an empty one
    }
  }
  return sanitizeSettings(stored);
}

export function saveSettings(storage: SettingsStorage, settings: unknown): Settings {
  const clean = sanitizeSettings(settings);
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(clean));
    storage.setItem(LEGACY_THEME_KEY, clean.theme);
  } catch {
    // full or blocked: the settings still apply for this visit
  }
  return clean;
}

// Bundled fonts provide `stylesheet`; hosted fonts provide `google`; system
// fonts need neither.
export function fontStylesheetUrl(font: Font | null | undefined): string {
  if (!font) return "";
  if (font.stylesheet) return font.stylesheet;
  if (!font.google) return "";
  return `https://fonts.googleapis.com/css2?family=${font.google}&display=swap`;
}

// The font the settings ask for. A custom family keeps the default font next in
// its stack (index.html always loads it), so a name Google does not know falls
// back to the default rather than to the system font. Custom with no name yet
// is just the default.
export function resolveFont(settings: Pick<Settings, "font" | "customFont">): Font {
  const fallback = FONTS.find((entry) => entry.id === DEFAULT_SETTINGS.font)!;
  if (settings.font === CUSTOM_FONT) {
    const name = customFontFamily(settings.customFont);
    if (!name) return fallback;
    // No axes asked for: css2 refuses a weight the family does not have.
    return { id: CUSTOM_FONT, label: name, family: `"${name}", ${fallback.family}`, google: name.replace(/ /g, "+") };
  }
  return FONTS.find((entry) => entry.id === settings.font) ?? fallback;
}

export function findCloakPreset(title: string, iconUrl: string): string {
  if (!title && !iconUrl) return "";
  const preset = CLOAK_PRESETS.find((entry) => entry.title === title && entry.icon === iconUrl);
  return preset ? preset.id : "";
}

function keyName(key: string): string {
  if (key === " ") return "Space";
  return key.length === 1 ? key.toUpperCase() : key;
}

export type KeyEventLike = {
  key?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
};

export function formatKeyCombo(event: KeyEventLike | null | undefined): string {
  if (!event || !event.key || MODIFIER_KEYS.includes(event.key)) return "";
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  parts.push(keyName(event.key));
  return parts.join("+");
}

export function matchesKeyCombo(event: KeyEventLike | null | undefined, combo: string): boolean {
  return Boolean(combo) && formatKeyCombo(event) === combo;
}
