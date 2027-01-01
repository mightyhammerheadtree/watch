// The document-level behaviour that settings drive, ported from
// assets/js/b.settings.js: the panic key, leave confirmation, the cloak while
// the tab is hidden, and launch mode (re-opening breeze inside an about:blank
// or blob tab). The settings dialog itself lives in src/pages/settings.
import { useEffect } from "react";
import { asset } from "../lib/asset";
import { inLoaderFrame, leaveLoaderFrame } from "../lib/loader";
import { glyphs } from "../lib/globals";
import { matchesKeyCombo, type Settings } from "../lib/settings";
import { settingsStore } from "../stores/settings";
import { applyCloak, DEFAULT_ICON, DEFAULT_TITLE } from "./applySettings";

// Set before navigating away deliberately (panic, launch), so the leave
// confirmation does not stand in the way.
let leavingOnPurpose = false;
// While the panic key recorder listens, the old key must not fire.
let recordingPanicKey = false;
// Launch mode fires once per document, not once per mount (StrictMode mounts twice).
let launchChecked = false;

/** Called by the panic key recorder in settings. */
export function setPanicRecording(on: boolean): void {
  recordingPanicKey = on;
}

// The one place that sends a window elsewhere; a seam so tests can watch it.
export const navigation = {
  replace(target: Window, url: string): void {
    target.location.replace(url);
  },
};

function leave(url: string): void {
  leavingOnPurpose = true;
  // A one-file copy shows breeze in a frame from another site, which cannot
  // move the tab; the copy's page does it when asked.
  if (inLoaderFrame()) leaveLoaderFrame(url);
  else navigation.replace(window, url);
}

function panic(settings: Settings): void {
  leavingOnPurpose = true;
  if (inLoaderFrame()) return leaveLoaderFrame(settings.panicUrl);
  // Inside a launcher breeze runs in an iframe; send the whole tab away.
  let target: Window = window;
  try {
    if (window.top && window.top.location.href) target = window.top;
  } catch {
    target = window;
  }
  navigation.replace(target, settings.panicUrl);
}

/**
 * The panic key. Listens in the capture phase on this document, and the
 * browser's KeyRelay forwards key presses from inside proxied pages and games
 * here too. Returns true when it fired.
 */
export function handlePanicKey(event: KeyboardEvent): boolean {
  if (recordingPanicKey) return false;
  const settings = settingsStore.get();
  if (!matchesKeyCombo(event, settings.panicKey)) return false;
  event.preventDefault();
  event.stopPropagation();
  panic(settings);
  return true;
}

export function isInsideLauncher(): boolean {
  // The frame of a one-file copy is not a launcher: the copy's address is
  // still in the tab, so launch mode has to run there too.
  if (inLoaderFrame()) return false;
  try {
    return window.top !== window;
  } catch {
    return true;
  }
}

// Launcher documents sit outside the observed page, so they are disguised
// here.
function launcherTitle(settings: Settings): string {
  const title = settings.cloakTitle || DEFAULT_TITLE;
  const swapper = glyphs();
  return swapper?.isEnabled() ? swapper.swap(title) : title;
}

function launcherIconUrl(settings: Settings): string {
  return settings.cloakIcon || asset(DEFAULT_ICON);
}

export function openAboutBlank(settings: Settings): boolean {
  const win = window.open("about:blank", "_blank");
  if (!win) return false;
  const doc = win.document;
  doc.title = launcherTitle(settings);
  const icon = doc.createElement("link");
  icon.rel = "icon";
  icon.href = launcherIconUrl(settings);
  doc.head.appendChild(icon);
  doc.body.style.margin = "0";
  const frame = doc.createElement("iframe");
  frame.src = location.href;
  frame.allow = "fullscreen; clipboard-read; clipboard-write; autoplay";
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;";
  doc.body.appendChild(frame);
  return true;
}

function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function openBlob(settings: Settings): boolean {
  const html = `<!doctype html><html><head><meta charset="utf-8">
<title>${escapeHtml(launcherTitle(settings))}</title>
<link rel="icon" href="${escapeHtml(launcherIconUrl(settings))}">
<style>html,body{margin:0;height:100%;background:#000}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
</head><body><iframe src="${escapeHtml(location.href)}" allow="fullscreen; clipboard-read; clipboard-write; autoplay"></iframe></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const win = window.open(url, "_blank");
  return Boolean(win);
}

// Re-opens breeze inside an about:blank or blob tab so its real address
// never lands in history, then sends this tab to the panic url.
export function launch(settings: Settings = settingsStore.get()): boolean {
  if (settings.launchMode === "off" || isInsideLauncher()) return true;
  const opened = settings.launchMode === "blob" ? openBlob(settings) : openAboutBlank(settings);
  if (opened) leave(settings.panicUrl);
  return opened;
}

function onKeyDown(event: KeyboardEvent): void {
  handlePanicKey(event);
}

function onVisibilityChange(): void {
  applyCloak(settingsStore.get());
}

function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (leavingOnPurpose || !settingsStore.get().confirmLeave) return;
  event.preventDefault();
  event.returnValue = "";
}

// The Launch mode row says it "launches on your first click each visit", but
// this fires on load, as b.settings.js does (its comment says the same thing
// about a first click; the code waits only for DOMContentLoaded). Most
// browsers block a popup without a user gesture, so in practice it often only
// works when popups are allowed for the site. Kept as is so a later product
// decision can align the two.
function launchOnLoad(): void {
  if (launchChecked) return;
  launchChecked = true;
  if (settingsStore.get().launchMode === "off" || isInsideLauncher()) return;
  const run = () => {
    if (settingsStore.get().launchMode !== "off") launch();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}

/** Mounted once, in App. */
export function useDocumentBehaviours(): void {
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    launchOnLoad();
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);
}

export function resetForTests(): void {
  leavingOnPurpose = false;
  recordingPanicKey = false;
  launchChecked = false;
}
