import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadAnnouncements, resetForTests as resetAnnouncements } from "../stores/announcements";
import { openGame, uiStore } from "../stores/ui";
import { useWhatsNewAutoOpen } from "./useAnnouncements";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILE = { entries: [{ id: "n2", version: "1.2.0", title: "Two" }, { id: "n1", version: "1.1.0", title: "One" }] };

let host: HTMLDivElement;
let root: Root;

function Probe() {
  useWhatsNewAutoOpen();
  return null;
}

async function mount(seen: string | null, other = true) {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(FILE))));
  if (other) localStorage.setItem("breeze_settings", "{}");
  if (seen) localStorage.setItem("breeze_whatsnew_seen", seen);
  resetAnnouncements();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Probe />));
  await act(async () => void (await loadAnnouncements()));
}

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  location.hash = "";
});

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

it("opens What's new once, after the launch screen, for a returning visitor with something unseen", async () => {
  await mount("n1");
  await wait(3799);
  expect(uiStore.get().whatsNewOpen).toBe(false);
  await wait(1);
  expect(uiStore.get().whatsNewOpen).toBe(true);
});

it("stays closed for a first-time visitor, who is seeded instead", async () => {
  await mount(null, false);
  await wait(10_000);
  expect(uiStore.get().whatsNewOpen).toBe(false);
  expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n2");
});

it("stays closed when nothing is unseen", async () => {
  await mount("n2");
  await wait(10_000);
  expect(uiStore.get().whatsNewOpen).toBe(false);
});

it("stays closed when the browser is up at that moment", async () => {
  await mount("n1");
  location.hash = "#/browser";
  await wait(10_000);
  expect(uiStore.get().whatsNewOpen).toBe(false);
});

it("stays closed behind a game player", async () => {
  await mount("n1");
  openGame({ id: "a", name: "A", path: "a", source: "games" });
  await wait(10_000);
  expect(uiStore.get().whatsNewOpen).toBe(false);
});
