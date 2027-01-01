import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { updateSettings } from "../stores/settings";
import { GridWind, resetForTests, windAllowed } from "./GridWind";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("windAllowed", () => {
  it("needs animations on, the grid on and no reduced-motion preference", () => {
    expect(windAllowed({ animations: true, showGrid: true, reducedMotion: false })).toBe(true);
    expect(windAllowed({ animations: false, showGrid: true, reducedMotion: false })).toBe(false);
    expect(windAllowed({ animations: true, showGrid: false, reducedMotion: false })).toBe(false);
    expect(windAllowed({ animations: true, showGrid: true, reducedMotion: true })).toBe(false);
  });
});

describe("<GridWind/>", () => {
  let host: HTMLDivElement;
  let root: Root;
  let reduce = false;
  const raf = vi.fn((_callback: FrameRequestCallback) => 1);

  beforeEach(() => {
    reduce = false;
    raf.mockClear();
    vi.stubGlobal("requestAnimationFrame", raf);
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    resetForTests();
    // jsdom has no 2d context.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      setTransform() {},
      clearRect() {},
      fillRect() {},
      fillStyle: "",
    } as unknown as CanvasRenderingContext2D);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce") && reduce,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const render = () => act(async () => root.render(<GridWind />));
  const canvas = () => host.querySelector("canvas");

  it("draws on one canvas no larger than the window when everything allows it", async () => {
    await render();
    expect(canvas()).not.toBeNull();
    expect(canvas()!.getAttribute("aria-hidden")).toBe("true");
    expect(canvas()!.width).toBe(innerWidth * (devicePixelRatio || 1));
    expect(canvas()!.height).toBe(innerHeight * (devicePixelRatio || 1));
    // The load gust starts the frame loop.
    expect(raf).toHaveBeenCalled();
  });

  it("still blows the load gust under StrictMode's double mount", async () => {
    const fillRect = vi.fn();
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
      setTransform() {},
      clearRect() {},
      fillRect,
      fillStyle: "",
    } as unknown as CanvasRenderingContext2D);
    await act(async () => root.render(<StrictMode><GridWind /></StrictMode>));
    const frame = raf.mock.calls.at(-1)?.[0] as FrameRequestCallback | undefined;
    frame?.(0);
    expect(fillRect).toHaveBeenCalled();
  });

  it("stops its frame loop while paused", async () => {
    await render();
    const frame = raf.mock.calls.at(-1)![0];
    await act(async () => root.render(<GridWind paused />));
    raf.mockClear();
    frame(0);
    expect(raf).not.toHaveBeenCalled();
    // Unpausing wakes it again.
    await act(async () => root.render(<GridWind />));
    expect(raf).toHaveBeenCalled();
  });

  it("stops drawing while the tab is hidden", async () => {
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    await render();
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(cancel).toHaveBeenCalled();
    raf.mockClear();
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 10 }));
    expect(raf).not.toHaveBeenCalled();
    delete (document as { hidden?: boolean }).hidden;
  });

  it("is not there with animations off", async () => {
    updateSettings({ animations: false });
    await render();
    expect(canvas()).toBeNull();
    expect(raf).not.toHaveBeenCalled();
  });

  it("is not there with the grid off", async () => {
    updateSettings({ showGrid: false });
    await render();
    expect(canvas()).toBeNull();
  });

  it("is not there under reduced motion", async () => {
    reduce = true;
    await render();
    expect(canvas()).toBeNull();
    expect(raf).not.toHaveBeenCalled();
  });

  it("goes away when animations are turned off later", async () => {
    await render();
    expect(canvas()).not.toBeNull();
    await act(async () => updateSettings({ animations: false }));
    expect(canvas()).toBeNull();
  });
});
