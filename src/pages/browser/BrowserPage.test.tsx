import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import { BrowserPage } from "./BrowserPage";
import { browserStore, openInBrowser } from "./store";

// The SW-free rewriting engine fetches through staticFetch; make it fail fast
// so the frame settles on its error document instead of probing real relays.
vi.mock("../../lib/static-net", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/static-net")>();
  return {
    ...actual,
    staticFetch: vi.fn(async () => {
      throw new TypeError("offline");
    }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("<BrowserPage/>", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    location.hash = "";
  });

  it("opens a new tab page when it opens empty, and hides inactive panes", async () => {
    await act(async () => root.render(<BrowserPage hidden={false} />));
    expect(browserStore.get().tabs).toHaveLength(1);
    expect(host.querySelectorAll(".browser-pane .home")).toHaveLength(1);

    await act(async () => host.querySelector<HTMLButtonElement>(".browser-newtab")!.click());
    const panes = host.querySelectorAll<HTMLElement>(".browser-pane");
    expect(panes).toHaveLength(2);
    expect(panes[0]!.hidden).toBe(true);
    expect(panes[1]!.hidden).toBe(false);
    expect(host.querySelectorAll('[role="tab"][aria-selected="true"]')).toHaveLength(1);
  });

  it("the toolbar close button closes every tab and goes home", async () => {
    location.hash = "#/browser";
    await act(async () => root.render(<BrowserPage hidden={false} />));
    await act(async () => host.querySelector<HTMLButtonElement>(".browser-newtab")!.click());
    expect(host.querySelectorAll(".browser-pane")).toHaveLength(2);

    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Close browser"]')!.click());
    expect(browserStore.get().tabs).toHaveLength(0);
    expect(host.querySelectorAll(".browser-pane")).toHaveLength(0);
    expect(location.hash).toBe("#/");

    // Reopening starts from one fresh new tab.
    await act(async () => root.render(<BrowserPage hidden />));
    await act(async () => root.render(<BrowserPage hidden={false} />));
    expect(browserStore.get().tabs).toHaveLength(1);
  });

  it("stays out of the way while hidden", async () => {
    await act(async () => root.render(<BrowserPage hidden />));
    expect(host.querySelector<HTMLElement>(".browser")!.hidden).toBe(true);
    expect(browserStore.get().tabs).toHaveLength(0);
  });

  it("collapses the tab list from the toolbar", async () => {
    await act(async () => root.render(<BrowserPage hidden={false} />));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Toggle tab bar"]')!.click());
    expect(host.querySelector(".browser-sidebar")!.classList.contains("is-collapsed")).toBe(true);
    expect(localStorage.getItem("breeze_browser_collapsed")).toBe("1");
  });

  it("falls back to the rewriting engine when no service worker can start", async () => {
    // jsdom has no service worker: ensureEngine() must resolve with the
    // SW-free rewriting engine (no proxy-error alert), and the tab gets a
    // frame that settles on the error document.
    const create = (URL as { createObjectURL?: unknown }).createObjectURL;
    const revoke = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
    (URL as { createObjectURL: unknown }).createObjectURL = () => "blob:mock";
    (URL as { revokeObjectURL: unknown }).revokeObjectURL = () => {};
    try {
      openInBrowser("example.com");
      await act(async () => root.render(<BrowserPage hidden={false} />));
      expect(host.querySelector('[role="alert"]')).toBeNull();
      const iframe = host.querySelector<HTMLIFrameElement>(".browser-pane iframe");
      expect(iframe).not.toBeNull();
      expect(iframe!.src).toBe("blob:mock");
    } finally {
      (URL as { createObjectURL?: unknown }).createObjectURL = create;
      (URL as { revokeObjectURL?: unknown }).revokeObjectURL = revoke;
    }
  });
});
