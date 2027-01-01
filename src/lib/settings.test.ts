import {
  APPEARANCES,
  CLOAK_PRESETS,
  CUSTOM_FONT,
  CUSTOM_FONT_MAX,
  DEFAULT_SETTINGS,
  FONTS,
  LAUNCH_MODES,
  LEGACY_THEME_KEY,
  SEARCH_ENGINE_NAMES,
  SETTINGS_KEY,
  THEMES,
  TRANSPORTS,
  UI_SCALES,
  customFontFamily,
  findCloakPreset,
  fontStylesheetUrl,
  formatKeyCombo,
  isValidWispUrl,
  loadSettings,
  matchesKeyCombo,
  resolveFont,
  sanitizeSettings,
  saveSettings,
} from "./settings";
import { SEARCH_ENGINES } from "./browser-url";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => void data.set(key, String(value)),
    data,
  };
}

// ---- catalogues ----------------------------------------------------------

describe("catalogues", () => {
  it("the engine list matches the engines resolveUrl knows how to use", () => {
    expect([...SEARCH_ENGINE_NAMES].sort()).toEqual(Object.keys(SEARCH_ENGINES).sort());
  });

  it("every catalogue has unique ids and contains its default", () => {
    const catalogues: [{ id: string }[], string][] = [
      [THEMES, DEFAULT_SETTINGS.theme],
      [FONTS, DEFAULT_SETTINGS.font],
      [UI_SCALES, DEFAULT_SETTINGS.uiScale],
      [LAUNCH_MODES, DEFAULT_SETTINGS.launchMode],
      [TRANSPORTS, DEFAULT_SETTINGS.transport],
    ];
    for (const [list, fallback] of catalogues) {
      const ids = list.map((entry) => entry.id);
      expect(new Set(ids).size, `duplicate id in ${ids}`).toBe(ids.length);
      expect(ids.includes(fallback), `${fallback} missing from ${ids}`).toBe(true);
    }
  });

  it("themes carry a dark and a light accent swatch for the picker", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(8);
    for (const theme of THEMES) {
      expect(theme.swatch.length, theme.id).toBe(2);
      theme.swatch.forEach((colour) => expect(colour, theme.id).toMatch(/^#[0-9a-f]{6}$/i));
    }
  });

  it("cloak presets each have a title and an https icon", () => {
    expect(CLOAK_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of CLOAK_PRESETS) {
      expect(preset.title, preset.id).toBeTruthy();
      expect(preset.icon, preset.id).toMatch(/^https:\/\//);
    }
  });
});

// ---- sanitizing ------------------------------------------------------------

describe("sanitizeSettings", () => {
  it("fills every missing field from the defaults", () => {
    expect(sanitizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings("garbage")).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid values", () => {
    const settings = sanitizeSettings({
      searchEngine: "DuckDuckGo",
      wispServer: "wss://wisp.example.com/",
      networkBackend: "wisp-pulsar",
      pulsarServer: "192.0.2.10:4393",
      tmdbKey: "abc123key",
      cloakTitle: "Classes",
      cloakIcon: "https://example.com/icon.png",
      launchMode: "blob",
      cloakOnBlur: true,
      confirmLeave: true,
      disguiseText: false,
      panicKey: "Ctrl+Shift+K",
      panicUrl: "https://example.com/",
      theme: THEMES[1]!.id,
      accentColor: "#12ab9f",
      appearance: "dark",
      glass: true,
      font: FONTS[1]!.id,
      customFont: "Space Grotesk",
      uiScale: "large",
      animations: false,
      showGrid: false,
      background: "https://example.com/wall.jpg",
      backgroundDim: 25,
      proxyGames: false,
      legacyProxy: true,
      transport: "libcurl",
      catchPopups: true,
      blockAds: false,
      musicIsland: false,
      holdTabs: true,
      christmasMode: true,
    });

    expect(settings).toEqual({
      v: 2,
      railPinned: false,
      searchEngine: "DuckDuckGo",
      wispServer: "wss://wisp.example.com/",
      networkBackend: "wisp-pulsar",
      pulsarServer: "192.0.2.10:4393",
      tmdbKey: "abc123key",
      cloakTitle: "Classes",
      cloakIcon: "https://example.com/icon.png",
      launchMode: "blob",
      cloakOnBlur: true,
      confirmLeave: true,
      disguiseText: false,
      panicKey: "Ctrl+Shift+K",
      panicUrl: "https://example.com/",
      theme: THEMES[1]!.id,
      accentColor: "#12ab9f",
      appearance: "dark",
      glass: true,
      font: FONTS[1]!.id,
      customFont: "Space Grotesk",
      uiScale: "large",
      animations: false,
      showGrid: false,
      background: "https://example.com/wall.jpg",
      backgroundDim: 25,
      proxyGames: false,
      legacyProxy: true,
      transport: "libcurl",
      catchPopups: true,
      blockAds: false,
      musicIsland: false,
      holdTabs: true,
      christmasMode: true,
    });
  });

  it("replaces invalid values with defaults", () => {
    const settings = sanitizeSettings({
      searchEngine: "AltaVista",
      wispServer: "https://not-a-socket.example/",
      launchMode: "window.open",
      cloakOnBlur: "yes",
      panicUrl: "javascript:alert(1)",
      cloakIcon: "javascript:alert(1)",
      theme: "does-not-exist",
      font: "Comic Sans",
      uiScale: 3,
      animations: "off",
      christmasMode: "yes",
      transport: "curl",
      unknownKey: 42,
    });

    expect(settings.searchEngine).toBe(DEFAULT_SETTINGS.searchEngine);
    expect(settings.wispServer).toBe("");
    expect(settings.launchMode).toBe(DEFAULT_SETTINGS.launchMode);
    expect(settings.cloakOnBlur).toBe(false);
    expect(settings.panicUrl).toBe(DEFAULT_SETTINGS.panicUrl);
    expect(settings.cloakIcon).toBe("");
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(settings.font).toBe(DEFAULT_SETTINGS.font);
    expect(settings.uiScale).toBe(DEFAULT_SETTINGS.uiScale);
    // Non-boolean input keeps the default rather than being read as truthy.
    expect(settings.animations).toBe(DEFAULT_SETTINGS.animations);
    expect(settings.christmasMode).toBe(DEFAULT_SETTINGS.christmasMode);
    expect(settings.transport).toBe("epoxy");
    expect(settings.networkBackend).toBe("auto");
    expect(settings.pulsarServer).toBe("");
    expect(settings.tmdbKey).toBe("");
    expect(sanitizeSettings({ networkBackend: "smoke-signals" }).networkBackend).toBe("auto");
    expect(sanitizeSettings({ pulsarServer: "https://pulsar.example/4393" }).pulsarServer).toBe("");
    expect(sanitizeSettings({ pulsarServer: "pulsar.example:99999" }).pulsarServer).toBe("");
    expect(sanitizeSettings({ pulsarServer: " pulsar.example " }).pulsarServer).toBe("pulsar.example");
    expect(sanitizeSettings({ tmdbKey: "has spaces" }).tmdbKey).toBe("");
    expect("unknownKey" in settings).toBe(false);
  });

  it("migrates the old aboutBlank switch to a launch mode", () => {
    expect(sanitizeSettings({ aboutBlank: true }).launchMode).toBe("about:blank");
    expect(sanitizeSettings({ aboutBlank: false }).launchMode).toBe("off");
    // An explicit launch mode wins over the legacy flag.
    expect(sanitizeSettings({ aboutBlank: true, launchMode: "blob" }).launchMode).toBe("blob");
    expect("aboutBlank" in sanitizeSettings({ aboutBlank: true })).toBe(false);
  });

  it("trims text fields", () => {
    const settings = sanitizeSettings({ cloakTitle: "  Classes  ", wispServer: " wss://a.b/ " });
    expect(settings.cloakTitle).toBe("Classes");
    expect(settings.wispServer).toBe("wss://a.b/");
  });

  it("keeps an uploaded or linked background and drops anything else", () => {
    expect(sanitizeSettings({ background: "upload" }).background).toBe("upload");
    expect(sanitizeSettings({ background: " https://example.com/a.png " }).background).toBe("https://example.com/a.png");
    expect(sanitizeSettings({ background: "javascript:alert(1)" }).background).toBe("");
    expect(sanitizeSettings({ background: 7 }).background).toBe("");
  });

  it("clamps the background dim to a whole percent", () => {
    expect(sanitizeSettings({ backgroundDim: 0 }).backgroundDim).toBe(0);
    expect(sanitizeSettings({ backgroundDim: 33.6 }).backgroundDim).toBe(34);
    expect(sanitizeSettings({ backgroundDim: 400 }).backgroundDim).toBe(90);
    expect(sanitizeSettings({ backgroundDim: -5 }).backgroundDim).toBe(0);
    expect(sanitizeSettings({ backgroundDim: "50" }).backgroundDim).toBe(DEFAULT_SETTINGS.backgroundDim);
  });

  it("accepts the custom accent and only a full hex colour for it", () => {
    const custom = sanitizeSettings({ theme: "custom", accentColor: "#FF8800" });
    expect(custom.theme).toBe("custom");
    expect(custom.accentColor).toBe("#ff8800");
    expect(sanitizeSettings({ accentColor: "red" }).accentColor).toBe(DEFAULT_SETTINGS.accentColor);
    expect(sanitizeSettings({ accentColor: "#fff;}body{display:none" }).accentColor).toBe(DEFAULT_SETTINGS.accentColor);
    expect(sanitizeSettings({ glass: "yes" }).glass).toBe(false);
  });
});

describe("isValidWispUrl", () => {
  it("only accepts websocket urls", () => {
    expect(isValidWispUrl("wss://anura.pro/")).toBe(true);
    expect(isValidWispUrl("ws://localhost:8080/socket/")).toBe(true);
    expect(isValidWispUrl("https://anura.pro/")).toBe(false);
    expect(isValidWispUrl("anura.pro")).toBe(false);
    expect(isValidWispUrl("")).toBe(false);
    expect(isValidWispUrl(undefined)).toBe(false);
  });
});

// ---- persistence -----------------------------------------------------------

describe("persistence", () => {
  it("loadSettings returns defaults when nothing is stored or storage is corrupt", () => {
    expect(loadSettings(memoryStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage({ [SETTINGS_KEY]: "{not json" }))).toEqual(DEFAULT_SETTINGS);
  });

  it("fresh settings use Lexend as the default font", () => {
    expect(loadSettings(memoryStorage()).font).toBe("lexend");
  });

  it("a custom Google font survives a save and reload", () => {
    const storage = memoryStorage();
    saveSettings(storage, { ...DEFAULT_SETTINGS, font: CUSTOM_FONT, customFont: "  Space   Grotesk " });
    const loaded = loadSettings(storage);
    expect(loaded.font).toBe(CUSTOM_FONT);
    expect(loaded.customFont).toBe("Space Grotesk");
  });

  it("a stored custom family that would break the url or CSS is dropped on load", () => {
    const storage = memoryStorage({
      [SETTINGS_KEY]: JSON.stringify({ font: CUSTOM_FONT, customFont: 'Inter&family=Evil"};x{' }),
    });
    const loaded = loadSettings(storage);
    expect(loaded.font).toBe(CUSTOM_FONT);
    expect(loaded.customFont).toBe("");
    expect(resolveFont(loaded).id).toBe(DEFAULT_SETTINGS.font);
  });

  it("loadSettings falls back to the theme b.colors.js already stored", () => {
    const storage = memoryStorage({ [LEGACY_THEME_KEY]: THEMES[2]!.id });
    expect(loadSettings(storage).theme).toBe(THEMES[2]!.id);
  });

  it("saveSettings round-trips and keeps the legacy theme key in step", () => {
    const storage = memoryStorage();
    const saved = saveSettings(storage, { ...DEFAULT_SETTINGS, searchEngine: "Bing", theme: THEMES[1]!.id });

    expect(saved.searchEngine).toBe("Bing");
    expect(loadSettings(storage)).toEqual(saved);
    expect(storage.getItem(LEGACY_THEME_KEY)).toBe(THEMES[1]!.id);
  });

  it("settings saved before appearance existed stay dark with their accent", () => {
    const storage = memoryStorage({
      [SETTINGS_KEY]: JSON.stringify({ theme: "ocean" }),
    });
    const loaded = loadSettings(storage);
    expect(loaded.appearance).toBe("dark");
    expect(loaded.theme).toBe("ocean");
  });
});

// ---- appearance helpers ----------------------------------------------------

describe("fonts", () => {
  it("fontStylesheetUrl handles page-bundled and Google-hosted fonts", () => {
    const bundled = FONTS.find((font) => font.id === "lato");
    expect(fontStylesheetUrl(bundled)).toBe("");

    const remote = FONTS.find((font) => font.google);
    const url = fontStylesheetUrl(remote);
    expect(url).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?family=/);
    expect(url).toMatch(/display=swap$/);
    expect(fontStylesheetUrl(undefined)).toBe("");
  });

  it("the font picker includes Lexend with its Google Fonts stylesheet", () => {
    const lexend = FONTS.find((font) => font.id === "lexend");
    expect(lexend).toEqual({
      id: "lexend",
      label: "Lexend",
      family: '"Lexend"',
      google: "Lexend:wght@300..700",
      weight: 350,
    });
    expect(fontStylesheetUrl(lexend)).toMatch(/family=Lexend:wght@300\.\.700/);
  });

  it("the font picker includes Arial without an external stylesheet", () => {
    const arial = FONTS.find((font) => font.id === "arial");
    expect(arial).toEqual({
      id: "arial",
      label: "Arial",
      family: "Arial",
      google: null,
    });
    expect(fontStylesheetUrl(arial)).toBe("");
    expect(sanitizeSettings({ font: "arial" }).font).toBe("arial");
  });

  it("the font picker includes Google Sans with its hosted stylesheet", () => {
    const googleSans = FONTS.find((font) => font.id === "google-sans");
    expect(googleSans).toEqual({
      id: "google-sans",
      label: "Google Sans",
      family: '"Google Sans"',
      google: "Google+Sans:wght@400;500;600;700",
    });
    expect(fontStylesheetUrl(googleSans)).toMatch(/family=Google\+Sans:wght@400;500;600;700/);
  });

  it("Conduit ITC loads its bundled stylesheet instead of Google Fonts", () => {
    const conduit = FONTS.find((font) => font.id === "conduit-itc");
    expect(conduit?.family).toBe('"Conduit ITC"');
    // Document-relative, never root-absolute, so it also loads from a deep CDN path.
    expect(fontStylesheetUrl(conduit)).toBe("assets/fonts/conduit-itc/conduit-itc.css");
  });

  it("Google Sans Rounded loads its bundled stylesheet", () => {
    const rounded = FONTS.find((font) => font.id === "google-sans-rounded");
    expect(rounded?.family).toBe('"Google Sans Rounded"');
    expect(fontStylesheetUrl(rounded)).toBe("assets/fonts/google-sans-rounded/google-sans-rounded.css");
  });
});

describe("appearance", () => {
  it("defaults to dark and accepts only known values", () => {
    expect(DEFAULT_SETTINGS.appearance).toBe("dark");
    expect(APPEARANCES.map((entry) => entry.id)).toEqual(["system", "light", "dark"]);
    expect(sanitizeSettings({ appearance: "light" }).appearance).toBe("light");
    expect(sanitizeSettings({ appearance: "neon" }).appearance).toBe("dark");
    expect(sanitizeSettings(null).appearance).toBe("dark");
  });
});

// ---- cloak presets ---------------------------------------------------------

describe("cloak presets", () => {
  it("findCloakPreset recognises the preset a title and icon came from", () => {
    const preset = CLOAK_PRESETS[0]!;
    expect(findCloakPreset(preset.title, preset.icon)).toBe(preset.id);
    expect(findCloakPreset(preset.title, "https://elsewhere.example/icon.png")).toBe("");
    expect(findCloakPreset("", "")).toBe("");
  });
});

// ---- key combos ------------------------------------------------------------

describe("key combos", () => {
  it("formatKeyCombo describes a key press, modifiers first", () => {
    expect(formatKeyCombo({ key: "k", ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+K");
    expect(formatKeyCombo({ key: "Escape" })).toBe("Escape");
    expect(formatKeyCombo({ key: "`", altKey: true })).toBe("Alt+`");
    expect(formatKeyCombo({ key: " ", metaKey: true })).toBe("Meta+Space");
  });

  it("formatKeyCombo ignores a bare modifier press", () => {
    expect(formatKeyCombo({ key: "Shift", shiftKey: true })).toBe("");
    expect(formatKeyCombo({ key: "Control", ctrlKey: true })).toBe("");
  });

  it("matchesKeyCombo compares a key press against a stored combo", () => {
    expect(matchesKeyCombo({ key: "K", ctrlKey: true, shiftKey: true }, "Ctrl+Shift+K")).toBe(true);
    expect(matchesKeyCombo({ key: "k", ctrlKey: true }, "Ctrl+Shift+K")).toBe(false);
    expect(matchesKeyCombo({ key: "k" }, "")).toBe(false);
  });
});

// ---- v2 ---------------------------------------------------------------------

describe("v2 settings", () => {
  it("defaults to lexend and an unpinned rail", () => {
    expect(DEFAULT_SETTINGS.font).toBe("lexend");
    expect(DEFAULT_SETTINGS.railPinned).toBe(false);
  });
  it("keeps the legacy order, then the fonts added since", () => {
    expect(FONTS.map((f) => f.id)).toEqual([
      "lato", "arial", "inter", "lexend", "google-sans", "dm-sans", "space-grotesk", "nunito",
      "poppins", "ibm-plex-sans", "jetbrains-mono", "conduit-itc", "figtree", "google-sans-rounded",
    ]);
    expect(FONTS.find((f) => f.id === "figtree")?.google).toBe("Figtree:wght@400;500;600;700");
  });
  it("keeps a saved lexend as lexend, whatever the saved version", () => {
    const store = new Map([["breeze_settings", JSON.stringify({ font: "lexend" })]]);
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(loadSettings(storage).font).toBe("lexend");
    expect(sanitizeSettings({ v: 1, font: "lexend" }).font).toBe("lexend");
    expect(sanitizeSettings({ v: 2, font: "lexend" }).font).toBe("lexend");
  });
  it("keeps a saved figtree as figtree", () => {
    expect(sanitizeSettings({ font: "figtree" }).font).toBe("figtree");
  });
  it("the default theme swatch is the legacy white / near-black pair", () => {
    expect(THEMES.find((t) => t.id === "default")?.swatch).toEqual(["#ffffff", "#111111"]);
  });
  it("always writes v: 2", () => {
    expect(sanitizeSettings({ v: 1 }).v).toBe(2);
    expect(sanitizeSettings({}).v).toBe(2);
  });
  it("coerces railPinned to a boolean", () => {
    expect(sanitizeSettings({ railPinned: "yes" }).railPinned).toBe(false);
    expect(sanitizeSettings({ railPinned: true }).railPinned).toBe(true);
  });
});

describe("custom font", () => {
  it("customFontFamily keeps letters, digits and single spaces under the cap", () => {
    expect(customFontFamily(" Noto  Sans JP ")).toBe("Noto Sans JP");
    expect(customFontFamily("M PLUS 1p")).toBe("M PLUS 1p");
    for (const bad of ["", "Inter&display=block", 'Lexend"', "Roboto;}", "Sans/../x", "Ünïcode", 42, null]) {
      expect(customFontFamily(bad), String(bad)).toBe("");
    }
    expect(customFontFamily("a".repeat(CUSTOM_FONT_MAX))).toHaveLength(CUSTOM_FONT_MAX);
    expect(customFontFamily("a".repeat(CUSTOM_FONT_MAX + 1))).toBe("");
  });

  it("resolves to a Google Fonts stylesheet with the default font behind it", () => {
    const font = resolveFont({ font: CUSTOM_FONT, customFont: "Space Grotesk" });
    expect(font.family).toBe('"Space Grotesk", "Lexend"');
    expect(fontStylesheetUrl(font)).toBe("https://fonts.googleapis.com/css2?family=Space+Grotesk&display=swap");
  });

  it("is the default font until a family is named, and catalogue fonts resolve as before", () => {
    expect(resolveFont({ font: CUSTOM_FONT, customFont: "" }).id).toBe(DEFAULT_SETTINGS.font);
    expect(resolveFont({ font: CUSTOM_FONT, customFont: "Bad;Name" }).id).toBe(DEFAULT_SETTINGS.font);
    expect(resolveFont({ font: "inter", customFont: "Space Grotesk" }).id).toBe("inter");
  });
});
