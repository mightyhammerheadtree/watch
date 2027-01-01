// Resolves appearance (system/light/dark) and the accent stylesheet before
// first paint. Loaded as a blocking script in <head>, so it must not depend on
// any other module: it reads the raw saved settings itself and distrusts them.

const APPEARANCE_SETTINGS_KEY = "breeze_settings";
const APPEARANCE_LEGACY_THEME_KEY = "breeze:theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

// Every accent that has a stylesheet in assets/css/colors/. Kept in step with
// THEMES in src/lib/settings.ts by b.appearance.test.js. A saved id outside this
// list would point the accent link at a missing file and leave --accent unset.
const ACCENT_IDS = [
  "default", "slate", "ember", "moss", "rose", "violet", "ocean", "midnight", "crimson",
];

// The custom accent has no stylesheet: its tokens go in this <style>, placed
// after the accent link so it wins over the default file loaded there.
const CUSTOM_ACCENT = "custom";
const CUSTOM_ACCENT_STYLE_ID = "accent-custom";

// Breeze has always been dark, so dark is the answer for anything unrecognised.
function resolveAppearance(choice, systemPrefersDark) {
  if (choice === "light") return "light";
  if (choice === "system") return systemPrefersDark ? "dark" : "light";
  return "dark";
}

function readSaved(storage) {
  try {
    const saved = JSON.parse(storage.getItem(APPEARANCE_SETTINGS_KEY) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function readAppearanceChoice(storage) {
  const choice = readSaved(storage).appearance;
  return choice === "light" || choice === "system" ? choice : "dark";
}

// The value ends up in a stylesheet path, so only known accents pass.
function readAccent(storage) {
  const saved = readSaved(storage).theme;
  if (ACCENT_IDS.includes(saved)) return saved;
  try {
    const legacy = storage.getItem(APPEARANCE_LEGACY_THEME_KEY);
    if (ACCENT_IDS.includes(legacy)) return legacy;
  } catch {
    // blocked storage: fall through to the default
  }
  return "default";
}

// "" unless the custom accent is chosen and its colour is a plain hex, since
// the value is written into a stylesheet.
function readCustomAccent(storage) {
  const saved = readSaved(storage);
  if (saved.theme !== CUSTOM_ACCENT || typeof saved.accentColor !== "string") return "";
  return /^#[0-9a-f]{6}$/i.test(saved.accentColor) ? saved.accentColor.toLowerCase() : "";
}

// Text on the accent: near-black or white, whichever contrasts more.
function accentInk(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (luminance + 0.05) / 0.053 >= 1.05 / (luminance + 0.05) ? "#0a0a0a" : "#ffffff";
}

function customAccentCss(hex) {
  return `:root,.surface-dark,:root[data-appearance="light"]{--accent:${hex};--on-accent:${accentInk(hex)}}`;
}

function applyCustomAccent(doc, hex) {
  let style = doc.getElementById(CUSTOM_ACCENT_STYLE_ID);
  if (!hex) {
    if (style) style.remove();
    return;
  }
  if (!style) {
    const link = doc.getElementById("colorlink");
    if (!link || !link.after || !doc.createElementNS) return;
    // Namespaced for the SVG build, where the page is XML.
    style = doc.createElementNS("http://www.w3.org/1999/xhtml", "style");
    style.id = CUSTOM_ACCENT_STYLE_ID;
    link.after(style);
  }
  style.textContent = customAccentCss(hex);
}

function applyAppearance(doc, choice, systemPrefersDark) {
  const resolved = resolveAppearance(choice, systemPrefersDark);
  doc.documentElement.dataset.appearance = resolved;
  doc.documentElement.style.colorScheme = resolved;
}

function applyAccent(doc, accent) {
  const link = doc.getElementById("colorlink");
  if (!link) return;
  // Resolve against the link's own href (document-relative in index.html), not
  // the server root: a build served from a sub-path (/watch/) 404s on
  // "/assets/..." but the same relative file resolves fine.
  const current = link.getAttribute ? link.getAttribute("href") : link.href;
  let href;
  try {
    href = new URL(`assets/css/colors/${accent}.css`, doc.baseURI).href;
  } catch {
    href = `/assets/css/colors/${accent}.css`;
  }
  if (current !== href) link.setAttribute("href", href);
}

function initAppearance(win) {
  const query = win.matchMedia ? win.matchMedia(DARK_QUERY) : null;

  function sync() {
    let storage = null;
    try {
      storage = win.localStorage;
    } catch {
      storage = null;
    }
    const safe = storage || { getItem: () => null };
    applyAppearance(win.document, readAppearanceChoice(safe), Boolean(query && query.matches));
    const custom = readCustomAccent(safe);
    applyAccent(win.document, custom ? "default" : readAccent(safe));
    applyCustomAccent(win.document, custom);
  }

  sync();
  if (query && query.addEventListener) query.addEventListener("change", sync);
  return { sync };
}

if (typeof window !== "undefined") {
  window.breezeAppearance = initAppearance(window);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ACCENT_IDS,
    accentInk,
    applyAccent,
    customAccentCss,
    readCustomAccent,
    applyAppearance,
    initAppearance,
    readAccent,
    readAppearanceChoice,
    resolveAppearance,
  };
}
