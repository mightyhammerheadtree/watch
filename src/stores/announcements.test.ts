import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { isFirstVisitNow, loadAnnouncements, markWhatsNewSeen, resetForTests, useWhatsNewUnseen } from "./announcements";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILE = {
  banner: { id: "b1", text: "hello" },
  entries: [{ id: "n2", version: "1.2.0", title: "Two" }, { id: "n1", version: "1.1.0", title: "One" }],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(FILE))));
});
afterEach(() => vi.unstubAllGlobals());

describe("first-visit seeding", () => {
  it("saves the newest entry id for a visitor with no breeze data", async () => {
    resetForTests();
    expect(isFirstVisitNow()).toBe(true);
    await loadAnnouncements();
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n2");
  });

  it("does not seed a returning visitor who has other breeze data", async () => {
    localStorage.setItem("breeze_settings", "{}");
    resetForTests();
    expect(isFirstVisitNow()).toBe(false);
    await loadAnnouncements();
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBeNull();
  });

  it("does not touch an id that is already saved", async () => {
    localStorage.setItem("breeze_whatsnew_seen", "n1");
    resetForTests();
    await loadAnnouncements();
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n1");
  });

  it("saves nothing when the file is missing or empty", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));
    resetForTests();
    await loadAnnouncements();
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBeNull();
    resetForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ entries: [] }))));
    await loadAnnouncements();
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBeNull();
  });
});

describe("the bell's unread dot", () => {
  async function dot(): Promise<() => boolean> {
    let value = false;
    const host = document.createElement("div");
    const root = createRoot(host);
    function Probe() {
      value = useWhatsNewUnseen();
      return null;
    }
    await act(async () => root.render(createElement(Probe)));
    await act(async () => {});
    return () => value;
  }

  it("is off for a first visit (seeded at the newest) and on once a newer entry is published", async () => {
    resetForTests();
    const read = await dot();
    expect(read()).toBe(false);
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n2");
    // A later visit after a newer entry shipped: the saved id is now behind.
    localStorage.setItem("breeze_whatsnew_seen", "n1");
    resetForTests();
    const again = await dot();
    expect(again()).toBe(true);
  });

  it("is on for a returning visitor who never saved an id, and clears when marked seen", async () => {
    localStorage.setItem("breeze_settings", "{}");
    resetForTests();
    const read = await dot();
    expect(read()).toBe(true);
    await act(async () => markWhatsNewSeen());
    expect(read()).toBe(false);
    expect(localStorage.getItem("breeze_whatsnew_seen")).toBe("n2");
  });
});
