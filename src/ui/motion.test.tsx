import { act } from "react";
import { createRoot } from "react-dom/client";
import { canAnimate, motionOff, usePresence } from "./motion";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const proto = Element.prototype as unknown as { animate?: unknown };
const before = proto.animate;

afterEach(() => {
  proto.animate = before;
  document.documentElement.classList.remove("no-motion");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the reduced-motion guard", () => {
  it("is off with Animations off or a reduced-motion preference", () => {
    expect(motionOff()).toBe(false);
    document.documentElement.classList.add("no-motion");
    expect(motionOff()).toBe(true);
    document.documentElement.classList.remove("no-motion");
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }));
    expect(motionOff()).toBe(true);
  });

  it("only animates where the browser can and motion is on", () => {
    proto.animate = undefined;
    expect(canAnimate()).toBe(false);
    proto.animate = () => ({});
    expect(canAnimate()).toBe(true);
    document.documentElement.classList.add("no-motion");
    expect(canAnimate()).toBe(false);
  });
});

describe("usePresence", () => {
  let seen: { mounted: boolean; closing: boolean }[];
  function Probe({ open }: { open: boolean }) {
    seen.push(usePresence(open, 140));
    return null;
  }
  async function run(animate: boolean) {
    seen = [];
    proto.animate = animate ? () => ({}) : undefined;
    vi.useFakeTimers();
    const root = createRoot(document.createElement("div"));
    await act(async () => root.render(<Probe open />));
    await act(async () => root.render(<Probe open={false} />));
    const afterClose = seen.at(-1)!;
    await act(async () => vi.advanceTimersByTime(150));
    const later = seen.at(-1)!;
    await act(async () => root.unmount());
    return { afterClose, later };
  }

  it("keeps a closed overlay up for its exit, then lets it go", async () => {
    const { afterClose, later } = await run(true);
    expect(afterClose).toEqual({ mounted: true, closing: true });
    expect(later).toEqual({ mounted: false, closing: false });
  });

  it("lets it go at once when nothing can animate", async () => {
    const { afterClose } = await run(false);
    expect(afterClose).toEqual({ mounted: false, closing: false });
  });
});
