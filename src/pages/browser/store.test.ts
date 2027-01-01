import { updateSettings } from "../../stores/settings";
import {
  activate,
  back,
  browserStore,
  closeBrowser,
  closeTab,
  forward,
  frameOf,
  go,
  newTab,
  openInBrowser,
  registerFrame,
  reload,
  resetForTests,
  setCollapsed,
  setError,
  updateTab,
} from "./store";

afterEach(() => {
  location.hash = "";
});

it("opens home in a new tab by default", () => {
  openInBrowser();
  const s = browserStore.get();
  expect(s.tabs).toHaveLength(1);
  expect(s.tabs[0]).toMatchObject({ url: "breeze://home", isInternal: true });
  expect(location.hash).toBe("#/browser");
});

it("opens a search in a new tab, active and loading", () => {
  openInBrowser("example.com");
  const s = browserStore.get();
  expect(s.tabs[0]).toMatchObject({ url: "https://example.com", isInternal: false, title: "example.com", nav: 0 });
  expect(s.tabs[0]!.favicon).toContain("example.com");
  expect(s.activeId).toBe(s.tabs[0]!.id);
  expect(s.loading[s.activeId!]).toBe(true);
});

it("resolves searches with the chosen engine and bumps nav", () => {
  newTab();
  const id = browserStore.get().activeId!;
  go(id, "cats");
  const tab = browserStore.get().tabs.find((t) => t.id === id)!;
  expect(tab.url).toMatch(/google\.com\/search\?q=cats/);
  expect(tab.nav).toBe(1);
});

it("uses the search engine from settings", () => {
  updateSettings({ searchEngine: "DuckDuckGo" });
  newTab();
  const id = browserStore.get().activeId!;
  go(id, "cats");
  expect(browserStore.get().tabs[0]!.url).toBe("https://duckduckgo.com/?q=cats");
});

it("ignores an empty navigation", () => {
  newTab();
  const id = browserStore.get().activeId!;
  go(id, "   ");
  expect(browserStore.get().tabs[0]).toMatchObject({ url: "breeze://home", nav: 0 });
});

it("activates a neighbour when the active tab closes", () => {
  newTab(); newTab();
  const [a, b] = browserStore.get().tabs;
  closeTab(b!.id);
  expect(browserStore.get().activeId).toBe(a!.id);
});

it("keeps the active tab when another one closes", () => {
  newTab(); newTab(); newTab();
  const [a, b, c] = browserStore.get().tabs;
  activate(a!.id);
  closeTab(c!.id);
  expect(browserStore.get().activeId).toBe(a!.id);
  activate(b!.id);
  closeTab(b!.id);
  expect(browserStore.get().activeId).toBe(a!.id);
});

it("closing the last tab leaves the browser for home", () => {
  openInBrowser();
  closeTab(browserStore.get().tabs[0]!.id);
  expect(browserStore.get()).toMatchObject({ tabs: [], activeId: null });
  expect(location.hash).toBe("#/");
});

it("closing the last tab leaves the current page alone when the browser is hidden", () => {
  newTab();
  location.hash = "#/games";
  closeTab(browserStore.get().tabs[0]!.id);
  expect(browserStore.get().tabs).toEqual([]);
  expect(location.hash).toBe("#/games");
});

it("closeBrowser drops every tab, frame and load state, then goes home", () => {
  openInBrowser("example.com");
  openInBrowser("example.org");
  const [a, b] = browserStore.get().tabs;
  const frame = { back() {}, forward() {}, reload() {} };
  registerFrame(a!.id, { frame, iframe: document.createElement("iframe") });
  setError({ tabId: b!.id, message: "nope" });
  expect(browserStore.get().loading[a!.id]).toBe(true);

  closeBrowser();

  expect(browserStore.get()).toMatchObject({ tabs: [], activeId: null, loading: {}, error: null });
  expect(frameOf(a!.id)).toBeNull();
  expect(location.hash).toBe("#/");
});

it("a browser opened after closeBrowser starts from a single new tab", () => {
  openInBrowser("example.com");
  newTab();
  closeBrowser();
  openInBrowser();
  const s = browserStore.get();
  expect(s.tabs).toHaveLength(1);
  expect(s.tabs[0]).toMatchObject({ url: "breeze://home", isInternal: true });
  expect(s.activeId).toBe(s.tabs[0]!.id);
});

it("with Hold my Tabs on, closing leaves for home and keeps every tab and frame", () => {
  updateSettings({ holdTabs: true });
  try {
    openInBrowser("example.com");
    openInBrowser("example.org");
    const before = browserStore.get();
    const frame = { back() {}, forward() {}, reload() {} };
    registerFrame(before.tabs[0]!.id, { frame, iframe: document.createElement("iframe") });

    closeBrowser();

    expect(location.hash).toBe("#/");
    expect(browserStore.get().tabs).toEqual(before.tabs);
    expect(browserStore.get().activeId).toBe(before.activeId);
    expect(frameOf(before.tabs[0]!.id)?.frame).toBe(frame);
  } finally {
    updateSettings({ holdTabs: false });
  }
});

it("a url change from the page updates the tab without a new navigation", () => {
  openInBrowser("example.com");
  const id = browserStore.get().activeId!;
  updateTab(id, { url: "https://www.iana.org/help" });
  expect(browserStore.get().tabs[0]).toMatchObject({
    url: "https://www.iana.org/help",
    title: "iana.org",
    nav: 0,
  });
  expect(browserStore.get().loading[id]).toBe(false);
});

it("back, forward and reload go to the active tab's frame", () => {
  openInBrowser("example.com");
  const id = browserStore.get().activeId!;
  const frame = { back: vi.fn(), forward: vi.fn(), reload: vi.fn() };
  registerFrame(id, { frame, iframe: document.createElement("iframe") });
  back();
  forward();
  reload();
  expect(frame.back).toHaveBeenCalledOnce();
  expect(frame.forward).toHaveBeenCalledOnce();
  expect(frame.reload).toHaveBeenCalledOnce();
});

it("reloading an internal tab renders it again", () => {
  newTab();
  reload();
  expect(browserStore.get().tabs[0]!.nav).toBe(1);
});

it("persists the collapsed tab list", () => {
  setCollapsed(true);
  expect(localStorage.getItem("breeze_browser_collapsed")).toBe("1");
  resetForTests();
  expect(browserStore.get().collapsed).toBe(true);
  setCollapsed(false);
  expect(localStorage.getItem("breeze_browser_collapsed")).toBe("0");
});

it("records and clears an error", () => {
  newTab();
  const id = browserStore.get().activeId!;
  setError({ tabId: id, message: "could not start the proxy: no" });
  expect(browserStore.get().error).toEqual({ tabId: id, message: "could not start the proxy: no" });
  setError(null);
  expect(browserStore.get().error).toBeNull();
});
