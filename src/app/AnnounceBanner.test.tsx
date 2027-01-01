import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadAnnouncements, resetForTests as resetAnnouncements } from "../stores/announcements";
import { closeGame, openGame, openMovie, closeMovie, setGamesOpen } from "../stores/ui";
import { AnnounceBanner } from "./AnnounceBanner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const BANNER = { id: "b1", text: "maintenance tonight", href: "https://example.com/status", linkText: "details" };

async function mount(file: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(file))));
  resetAnnouncements();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<AnnounceBanner />));
  await act(async () => void (await loadAnnouncements()));
}

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  location.hash = "";
});

const bar = () => host.querySelector(".announce");

it("renders nothing when there is no banner", async () => {
  await mount({ banner: null, entries: [] });
  expect(bar()).toBeNull();
});

it("shows the text and an https link that opens safely", async () => {
  await mount({ banner: BANNER, entries: [] });
  expect(host.querySelector(".announce-text")!.textContent).toContain("maintenance tonight");
  const link = host.querySelector<HTMLAnchorElement>(".announce-link")!;
  expect(link.getAttribute("href")).toBe("https://example.com/status");
  expect(link.textContent).toBe("details");
  expect(link.target).toBe("_blank");
  expect(link.rel).toContain("noopener");
});

it("drops a link that is not https", async () => {
  await mount({ banner: { ...BANNER, href: "javascript:alert(1)" }, entries: [] });
  expect(host.querySelector(".announce-link")).toBeNull();
});

it("dismissing remembers the banner id, and a new banner shows again", async () => {
  await mount({ banner: BANNER, entries: [] });
  await act(async () => host.querySelector<HTMLButtonElement>(".announce-close")!.click());
  expect(localStorage.getItem("breeze_banner_dismissed")).toBe("b1");
  expect(bar()).toBeNull();
  await act(async () => root.unmount());
  host.remove();
  await mount({ banner: BANNER, entries: [] });
  expect(bar()).toBeNull();
  await act(async () => root.unmount());
  host.remove();
  await mount({ banner: { ...BANNER, id: "b2" }, entries: [] });
  expect(bar()).not.toBeNull();
});

it("is hidden on the browser route and behind a player", async () => {
  await mount({ banner: BANNER, entries: [] });
  expect(bar()).not.toBeNull();
  await act(async () => {
    location.hash = "#/browser";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(bar()).toBeNull();
  await act(async () => {
    location.hash = "";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(bar()).not.toBeNull();
  await act(async () => openGame({ id: "a", name: "A", path: "a", source: "games" }));
  expect(bar()).toBeNull();
  await act(async () => closeGame());
  await act(async () => openMovie({ type: "movie", id: 1, title: "T" }));
  expect(bar()).toBeNull();
  await act(async () => closeMovie());
  expect(bar()).not.toBeNull();
  // The games sheet hid it on the legacy site too.
  await act(async () => setGamesOpen(true));
  expect(bar()).toBeNull();
  await act(async () => setGamesOpen(false));
  expect(bar()).not.toBeNull();
});
