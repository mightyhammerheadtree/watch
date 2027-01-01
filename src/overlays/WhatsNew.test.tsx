import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { loadAnnouncements } from "../stores/announcements";
import { setWhatsNew } from "../stores/ui";
import { WhatsNew } from "./WhatsNew";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILE = {
  entries: [
    { id: "n3", version: "1.3.0", date: "2026-10-20", title: "Third", items: ["a", "b"], link: { href: "https://example.com/x", text: "read more" } },
    { id: "n2", version: "1.2.0", date: "2026-10-10", title: "Second", items: ["c"] },
    { id: "n1", title: "Plain title", items: [] },
  ],
};

let host: HTMLDivElement;
let root: Root;

async function mount(seen: string | null) {
  // A returning visitor: some breeze data, and the given last-seen id.
  localStorage.setItem("breeze_settings", "{}");
  if (seen) localStorage.setItem("breeze_whatsnew_seen", seen);
  const { resetForTests } = await import("../stores/announcements");
  resetForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<WhatsNew />));
  await act(async () => void (await loadAnnouncements()));
}

beforeEach(() => {
  document.body.innerHTML = "";
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(FILE))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const toggles = () => [...document.querySelectorAll<HTMLButtonElement>(".whatsnew-toggle")];

it("stays out of the page until opened", async () => {
  await mount("n1");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("opens as a 520px dialog titled in lowercase, newest entry open, the rest collapsed", async () => {
  await mount("n1");
  await act(async () => setWhatsNew(true));
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.style.width).toBe("520px");
  expect(dialog.querySelector("h2")!.textContent).toBe("what’s new");
  expect(toggles().map((t) => t.getAttribute("aria-expanded"))).toEqual(["true", "false", "false"]);
  expect(toggles().map((t) => t.querySelector(".whatsnew-entry-title")!.textContent)).toEqual(["v1.3.0", "v1.2.0", "Plain title"]);
  // The title is the summary line under a version heading; the date is formatted.
  expect(dialog.querySelector(".whatsnew-summary")!.textContent).toBe("Third");
  expect(dialog.querySelector(".whatsnew-date")!.textContent).toBe("Oct 20, 2026");
  expect(dialog.querySelectorAll(".whatsnew-entry")[0]!.querySelectorAll("li").length).toBe(2);
  const link = dialog.querySelector<HTMLAnchorElement>(".whatsnew-link")!;
  expect(link.getAttribute("href")).toBe("https://example.com/x");
  expect(link.rel).toContain("noopener");
});

it("toggles an entry with aria-expanded, and a closed body is inert", async () => {
  await mount("n1");
  await act(async () => setWhatsNew(true));
  const body = (i: number) => document.querySelectorAll<HTMLElement>(".whatsnew-body")[i]!;
  expect(body(1).hasAttribute("inert")).toBe(true);
  await act(async () => toggles()[1]!.click());
  expect(toggles()[1]!.getAttribute("aria-expanded")).toBe("true");
  expect(body(1).hasAttribute("inert")).toBe(false);
  expect(toggles()[1]!.getAttribute("aria-controls")).toBe(body(1).id);
  await act(async () => toggles()[0]!.click());
  expect(toggles()[0]!.getAttribute("aria-expanded")).toBe("false");
});

it("badges the unseen entries, keeps the badges while open, and marks the newest seen", async () => {
  await mount("n2");
  await act(async () => setWhatsNew(true));
  expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n3");
  const badges = [...document.querySelectorAll(".whatsnew-badge")];
  expect(badges.length).toBe(1);
  expect(badges[0]!.closest(".whatsnew-entry")!.querySelector(".whatsnew-entry-title")!.textContent).toBe("v1.3.0");
  expect(badges[0]!.textContent).toBe("new");
});

it("a first-time visitor sees no badges", async () => {
  localStorage.clear();
  const { resetForTests } = await import("../stores/announcements");
  resetForTests();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<WhatsNew />));
  await act(async () => void (await loadAnnouncements()));
  await act(async () => setWhatsNew(true));
  expect(document.querySelectorAll(".whatsnew-badge").length).toBe(0);
});

it("closes from the close button", async () => {
  await mount("n1");
  await act(async () => setWhatsNew(true));
  await act(async () => document.querySelector<HTMLButtonElement>("[data-dialog-close]")!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
