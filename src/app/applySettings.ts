// The DOM side of settings: everything a saved setting changes outside React.
// Idempotent, so it can run on every change of the settings store.
import { applyBackground } from "../lib/background";
import { appearance, glyphs } from "../lib/globals";
import { asset } from "../lib/asset";
import { UI_SCALES, fontStylesheetUrl, resolveFont, type Settings } from "../lib/settings";

export const DEFAULT_TITLE = "breeze";
export const DEFAULT_ICON = "assets/img/fav.webp";
const FONT_LINK_ID = "font-link";

// With "disguise when away" the cloak only shows while the tab is hidden. The
// title is written as plain text and never read back: the glyph swapper
// disguises it on its own.
export function applyCloak(settings: Settings): void {
  const disguised = !settings.cloakOnBlur || document.hidden;
  document.title = (disguised && settings.cloakTitle) || DEFAULT_TITLE;
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!icon) return;
  const iconUrl = disguised && settings.cloakIcon;
  icon.setAttribute("href", iconUrl || asset(DEFAULT_ICON));
  // A cloak icon can be any image type; the default is webp.
  if (iconUrl) icon.removeAttribute("type");
  else icon.setAttribute("type", "image/webp");
}

function applyFont(settings: Settings): void {
  const font = resolveFont(settings);
  const url = fontStylesheetUrl(font);
  const href = url ? asset(url) : "";
  let link = document.querySelector<HTMLLinkElement>(`link#${FONT_LINK_ID}`);
  if (!href) {
    link?.remove();
  } else if (!link) {
    link = document.createElement("link");
    link.id = FONT_LINK_ID;
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  } else if (link.getAttribute("href") !== href) {
    link.setAttribute("href", href);
  }
  // The glyph family only steps in for disguised letters the chosen font lacks.
  const fallback = [glyphs()?.fontFamily, 'system-ui, -apple-system, "Segoe UI", sans-serif'].filter(Boolean).join(", ");
  document.documentElement.style.setProperty("--font", `${font.family}, ${fallback}`);
  document.documentElement.style.setProperty("--font-weight", String(font.weight ?? 400));
}

function applyScale(settings: Settings): void {
  const scale = UI_SCALES.find((entry) => entry.id === settings.uiScale);
  document.documentElement.style.fontSize = scale && scale.percent !== 100 ? `${scale.percent}%` : "";
}

// `prev` is accepted so callers can pass the previous settings; every step here
// is already cheap and idempotent, so it is not needed to decide what to skip.
export function applySettings(settings: Settings, _prev?: Settings): void {
  const root = document.documentElement;
  applyCloak(settings);
  // Appearance and accent (the #colorlink swap and the custom-accent style
  // block) belong to the head script b.appearance.js, which reads the saved
  // settings itself. This must therefore run after they were saved.
  appearance()?.sync();
  applyFont(settings);
  applyScale(settings);
  root.classList.toggle("no-motion", !settings.animations);
  root.classList.toggle("glass", settings.glass);
  // b.glyphs.js reads disguiseText from storage before first paint, so the
  // first frame is already disguised; this keeps it in step afterwards.
  glyphs()?.set(settings.disguiseText);
  root.classList.toggle("has-grid", settings.showGrid);
  void applyBackground(settings);
}
