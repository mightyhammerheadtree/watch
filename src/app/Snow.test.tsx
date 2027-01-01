import { act } from "react";
import { createRoot } from "react-dom/client";
import Snow, { flakeCount, MAX_FLAKES } from "./Snow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("flakeCount", () => {
  it("scales with the viewport and stays within its bounds", () => {
    expect(flakeCount(390, 844)).toBeLessThan(flakeCount(1280, 800));
    expect(flakeCount(1920, 1080)).toBeLessThanOrEqual(MAX_FLAKES);
    expect(flakeCount(7680, 4320)).toBe(MAX_FLAKES);
    expect(flakeCount(10, 10)).toBeGreaterThan(0);
  });

  it("gives a still frame a third as many", () => {
    expect(flakeCount(1920, 1080, true)).toBe(Math.ceil(flakeCount(1920, 1080) / 3));
  });
});

describe("Snow", () => {
  function fakeContext() {
    const ctx = { setTransform: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillStyle: "" };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    return ctx;
  }

  afterEach(() => vi.restoreAllMocks());

  it("runs one frame loop while shown and cancels it and its listeners on unmount", async () => {
    fakeContext();
    const raf = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(7);
    const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    const removed = vi.spyOn(document, "removeEventListener");
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Snow still={false} />));
    expect(raf).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    expect(cancel).toHaveBeenCalledWith(7);
    expect(removed).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
  });

  it("paints one still frame with no loop when motion is off", async () => {
    const ctx = fakeContext();
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Snow still />));
    expect(raf).not.toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalledTimes(1);
    expect(ctx.arc).toHaveBeenCalledTimes(flakeCount(innerWidth, innerHeight, true));
    await act(async () => root.unmount());
  });
});
