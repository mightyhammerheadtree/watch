import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { settingsStore, updateSettings } from "../stores/settings";
import {
  handlePanicKey, isInsideLauncher, launch, navigation, setPanicRecording, useDocumentBehaviours,
} from "./useDocumentBehaviours";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getSettings = () => settingsStore.get();
const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });

let replace: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  replace = vi.spyOn(navigation, "replace").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("handlePanicKey", () => {
  it("does nothing without a panic key", () => {
    const event = key({ key: "Escape" });
    expect(handlePanicKey(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("fires on the saved combo only, and sends the top window to the panic url", () => {
    updateSettings({ panicKey: "Ctrl+Shift+X", panicUrl: "https://example.com/safe" });
    expect(handlePanicKey(key({ key: "x", ctrlKey: true }))).toBe(false);
    const event = key({ key: "x", ctrlKey: true, shiftKey: true });
    expect(handlePanicKey(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(replace).toHaveBeenCalledWith(window.top, "https://example.com/safe");
  });

  it("stays quiet while the recorder listens", () => {
    updateSettings({ panicKey: "P" });
    setPanicRecording(true);
    expect(handlePanicKey(key({ key: "p" }))).toBe(false);
    setPanicRecording(false);
    expect(handlePanicKey(key({ key: "p" }))).toBe(true);
  });
});

describe("launch mode", () => {
  it("is not inside a launcher at the top level", () => {
    expect(isInsideLauncher()).toBe(false);
  });

  it("does nothing when off or already inside a launcher", () => {
    const open = vi.spyOn(window, "open");
    expect(launch({ ...getSettings(), launchMode: "off" })).toBe(true);
    vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
    expect(isInsideLauncher()).toBe(true);
    expect(launch({ ...getSettings(), launchMode: "blob" })).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it("reports a blocked popup and stays put", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    expect(launch({ ...getSettings(), launchMode: "about:blank" })).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("opens a blob launcher framing this page, then leaves for the panic url", () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return "blob:launcher";
    });
    const open = vi.spyOn(window, "open").mockReturnValue({} as Window);
    expect(launch({ ...getSettings(), launchMode: "blob", cloakTitle: "Docs <1>", panicUrl: "https://example.com/" })).toBe(true);
    expect(open).toHaveBeenCalledWith("blob:launcher", "_blank");
    expect(replace).toHaveBeenCalledWith(window, "https://example.com/");
    return blobs[0]!.text().then((html) => {
      expect(html).toContain("<title>Docs &#60;1&#62;</title>");
      expect(html).toContain(`<iframe src="${location.href}"`);
    });
  });

  it("builds the about:blank launcher in the opened tab", () => {
    const doc = document.implementation.createHTMLDocument("");
    vi.spyOn(window, "open").mockReturnValue({ document: doc } as unknown as Window);
    expect(launch({ ...getSettings(), launchMode: "about:blank", cloakTitle: "Classes" })).toBe(true);
    expect(doc.title).toBe("Classes");
    expect(doc.querySelector("iframe")?.getAttribute("src")).toBe(location.href);
    expect(doc.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href).toContain("assets/img/fav.webp");
  });
});

describe("inside a one-file copy's frame", () => {
  // page.js names the frame; the page around it is a copy on another site.
  function framed() {
    const posted: unknown[] = [];
    window.name = "ld-frame";
    vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: (data: unknown) => posted.push(data) } as unknown as Window);
    vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
    return posted;
  }
  afterEach(() => {
    window.name = "";
  });

  it("asks the copy's page to send the tab to the panic url", () => {
    const posted = framed();
    updateSettings({ panicKey: "P", panicUrl: "https://example.com/safe" });
    expect(handlePanicKey(key({ key: "p" }))).toBe(true);
    expect(posted).toEqual([{ ld: "leave", url: "https://example.com/safe" }]);
    expect(replace).not.toHaveBeenCalled();
  });

  it("still launches, framing this page, and has the copy's page leave", () => {
    const posted = framed();
    expect(isInsideLauncher()).toBe(false);
    const doc = document.implementation.createHTMLDocument("");
    vi.spyOn(window, "open").mockReturnValue({ document: doc } as unknown as Window);
    expect(launch({ ...getSettings(), launchMode: "about:blank", panicUrl: "https://example.com/" })).toBe(true);
    expect(doc.querySelector("iframe")?.getAttribute("src")).toBe(location.href);
    expect(posted).toEqual([{ ld: "leave", url: "https://example.com/" }]);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("useDocumentBehaviours", () => {
  async function mount() {
    function Probe() {
      useDocumentBehaviours();
      return null;
    }
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(createElement(Probe)));
    return () => act(async () => root.unmount());
  }

  it("fires the panic key from the document in the capture phase", async () => {
    const unmount = await mount();
    updateSettings({ panicKey: "F9" });
    const event = key({ key: "F9" });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(replace).toHaveBeenCalledTimes(1);
    await unmount();
    document.body.dispatchEvent(key({ key: "F9" }));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("asks before leaving only when confirmLeave is on, and not after a panic", async () => {
    const unmount = await mount();
    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    updateSettings({ confirmLeave: true });
    expect(unload()).toBe(true);
    updateSettings({ panicKey: "F9" });
    document.body.dispatchEvent(key({ key: "F9" }));
    expect(unload()).toBe(false);
    await unmount();
  });

  it("re-applies the cloak when the tab is hidden and shown", async () => {
    const unmount = await mount();
    updateSettings({ cloakTitle: "Google Docs", cloakOnBlur: true });
    document.title = "breeze";
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(document.title).toBe("Google Docs");
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(document.title).toBe("breeze");
    await unmount();
  });

  it("launches on load when a launch mode is saved, once per document", async () => {
    updateSettings({ launchMode: "blob" });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    const open = vi.spyOn(window, "open").mockReturnValue({} as Window);
    const first = await mount();
    const second = await mount();
    expect(open).toHaveBeenCalledTimes(1);
    await first();
    await second();
  });
});
