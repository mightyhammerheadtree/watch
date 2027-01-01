// The browser's tab model: which tabs exist, which is active, what each one is
// showing, and the toolbar state around them. Pure state transitions; the
// Scramjet side lives in engine.ts and registers each tab's live frame here so
// back, forward and reload can reach it.
import { navigate, parseRoute } from "../../app/router";
import { getFavicon, hostnameOf, INTERNAL_HOME, isInternal, resolveUrl } from "../../lib/browser-url";
import { createStore } from "../../stores/createStore";
import { settingsStore } from "../../stores/settings";

export const COLLAPSED_KEY = "breeze_browser_collapsed";
const LOAD_TIMEOUT = 20000;

export type Tab = {
  // A numeric string: extensions see tabs through chrome.tabs, whose ids are
  // integers, so the engine hands Sapphire Number(id).
  id: string;
  url: string;
  title: string;
  favicon: string;
  isInternal: boolean;
  // Bumped on every navigation; the tab's frame is rebuilt when it changes.
  nav: number;
  // Runs on the Scramjet 2 engine even when Settings > Proxy picks 1.1.0:
  // roblox.com needs 2.x's frame plugin that turns Play into /blox/ (blox.ts).
  modern?: boolean;
};

export type BrowserState = {
  tabs: Tab[];
  activeId: string | null;
  collapsed: boolean;
  loading: Record<string, boolean>;
  error: { tabId: string; message: string } | null;
};

// What the engine knows about a tab's live page. Not React state: it is only
// ever called into, never rendered.
export type FrameLike = { back(): void; forward(): void; reload(): void; element?: HTMLIFrameElement | null };
export type FrameEntry = { frame: FrameLike; iframe: HTMLIFrameElement };

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function initial(): BrowserState {
  return { tabs: [], activeId: null, collapsed: readCollapsed(), loading: {}, error: null };
}

export const browserStore = createStore<BrowserState>(initial());

let tabCounter = 1;
const loadTimers = new Map<string, ReturnType<typeof setTimeout>>();
const frames = new Map<string, FrameEntry>();

// Read on use rather than cached: settings save as you type.
function resolve(value: string): string {
  return resolveUrl(value, settingsStore.get().searchEngine);
}

export const getTab = (id: string | null | undefined): Tab | null =>
  (id == null ? null : browserStore.get().tabs.find((tab) => tab.id === id)) ?? null;

function patchTab(id: string, patch: Partial<Tab>): void {
  browserStore.set((s) => ({ ...s, tabs: s.tabs.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)) }));
}

// What a tab shows for a url: internal pages are "new tab" with the house
// icon; anything else is named after its host.
function describe(url: string): Pick<Tab, "url" | "isInternal" | "title" | "favicon"> {
  return isInternal(url)
    ? { url, isInternal: true, title: "new tab", favicon: "" }
    : { url, isInternal: false, title: hostnameOf(url), favicon: getFavicon(url) };
}

// ---- loading --------------------------------------------------------------

export function startLoading(id: string): void {
  clearTimeout(loadTimers.get(id));
  loadTimers.set(id, setTimeout(() => stopLoading(id), LOAD_TIMEOUT));
  browserStore.set((s) => (s.loading[id] ? s : { ...s, loading: { ...s.loading, [id]: true } }));
}

export function stopLoading(id: string): void {
  clearTimeout(loadTimers.get(id));
  loadTimers.delete(id);
  browserStore.set((s) => (s.loading[id] === false ? s : { ...s, loading: { ...s.loading, [id]: false } }));
}

// ---- frames ---------------------------------------------------------------

export function registerFrame(id: string, entry: FrameEntry): void {
  frames.set(id, entry);
}

// Only the entry that registered may remove itself: a newer navigation may
// already have replaced it.
export function unregisterFrame(id: string, entry: FrameEntry): void {
  if (frames.get(id) === entry) frames.delete(id);
}

export const frameOf = (id: string | null | undefined): FrameEntry | null => (id == null ? null : frames.get(id) ?? null);

// ---- tabs -----------------------------------------------------------------

function addTab(rawUrl: string, modern = false): Tab {
  const url = resolve(rawUrl) || INTERNAL_HOME;
  const tab: Tab = { id: String(tabCounter++), nav: 0, ...describe(url), ...(modern ? { modern } : {}) };
  browserStore.set((s) => ({ ...s, tabs: [...s.tabs, tab], activeId: tab.id }));
  if (!tab.isInternal) startLoading(tab.id);
  return tab;
}

// Opens `input` (or the new tab page) in a new tab and shows the browser.
export function openInBrowser(input?: string, { modern = false }: { modern?: boolean } = {}): Tab {
  const tab = addTab(input ?? INTERNAL_HOME, modern);
  navigate({ name: "browser" });
  return tab;
}

export function newTab(): Tab {
  return addTab(INTERNAL_HOME);
}

export function activate(id: string): void {
  if (!getTab(id)) return;
  browserStore.set((s) => (s.activeId === id ? s : { ...s, activeId: id }));
}

export function closeTab(id: string): void {
  const { tabs, activeId } = browserStore.get();
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return;

  clearTimeout(loadTimers.get(id));
  loadTimers.delete(id);
  frames.delete(id);
  const rest = tabs.filter((tab) => tab.id !== id);
  const { [id]: _gone, ...loading } = browserStore.get().loading;
  const nextActive = activeId !== id ? activeId : (rest[Math.min(index, rest.length - 1)]?.id ?? null);
  browserStore.set((s) => ({
    ...s,
    tabs: rest,
    activeId: nextActive,
    loading,
    error: s.error?.tabId === id ? null : s.error,
  }));
  // The last tab closing closes the browser, as it always has. A tab closed
  // while the browser is hidden (an extension calling chrome.tabs.remove) must
  // not pull the user off whatever page they are on.
  if (rest.length === 0 && parseRoute(location.hash).name === "browser") navigate({ name: "home" });
}

// Closes every tab and leaves for home: the toolbar's close button. Unlike
// leaving by the island or Back, which keeps the tabs running, this drops every
// frame so nothing keeps playing. The next open starts with one new tab.
// With Hold my Tabs (Settings → Proxy) on, it only leaves, like the island:
// the tabs stay open and loaded for the next time the browser opens.
export function closeBrowser(): void {
  if (settingsStore.get().holdTabs) {
    navigate({ name: "home" });
    return;
  }
  for (const timer of loadTimers.values()) clearTimeout(timer);
  loadTimers.clear();
  frames.clear();
  browserStore.set((s) => ({ ...s, tabs: [], activeId: null, loading: {}, error: null }));
  navigate({ name: "home" });
}

// Navigates a tab: resolves the input like the address bar does and starts a
// fresh navigation (the tab's frame is rebuilt for it).
export function go(id: string, input: string): void {
  const tab = getTab(id);
  const resolved = resolve(input);
  if (!tab || !resolved) return;
  patchTab(id, { ...describe(resolved), nav: tab.nav + 1 });
  if (isInternal(resolved)) stopLoading(id);
  else startLoading(id);
}

// A url the page reached by itself (a link, pushState, a hash change). The
// frame is already there, so this only updates what the tab shows.
export function updateTab(id: string, patch: Partial<Omit<Tab, "id" | "nav">>): void {
  const tab = getTab(id);
  if (!tab) return;
  stopLoading(id);
  if (patch.url !== undefined) {
    if (!patch.url || patch.url === tab.url) return;
    patchTab(id, { ...describe(patch.url), ...patch });
    return;
  }
  patchTab(id, patch);
}

export function back(): void {
  frameOf(browserStore.get().activeId)?.frame.back();
}

export function forward(): void {
  frameOf(browserStore.get().activeId)?.frame.forward();
}

export function reload(): void {
  const tab = getTab(browserStore.get().activeId);
  if (!tab) return;
  if (tab.isInternal) go(tab.id, tab.url);
  else frameOf(tab.id)?.frame.reload();
}

export function setCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // the toggle still works for this session
  }
  browserStore.set((s) => ({ ...s, collapsed }));
}

export function setError(error: BrowserState["error"]): void {
  browserStore.set((s) => ({ ...s, error }));
}

export const useBrowser = <U,>(select: (state: BrowserState) => U): U => browserStore.use(select);

export function useBrowserTabCount(): number {
  return browserStore.use((s) => s.tabs.length);
}

export function resetForTests(): void {
  for (const timer of loadTimers.values()) clearTimeout(timer);
  loadTimers.clear();
  frames.clear();
  tabCounter = 1;
  browserStore.set(initial());
}
