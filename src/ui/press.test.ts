import { installPressFeedback, rippleGeometry, rippleHost, squishScale, squishTarget } from "./press";

const proto = Element.prototype as unknown as { animate?: unknown };
const before = proto.animate;

type FakeAnimation = { finished: Promise<void>; cancel: () => void; onfinish: null | (() => void); oncancel: null | (() => void) };
let calls: { el: Element; frames: Keyframe[]; options: KeyframeAnimationOptions }[];

beforeEach(() => {
  calls = [];
  document.body.innerHTML = "";
  document.documentElement.classList.remove("no-motion");
  proto.animate = function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions): FakeAnimation {
    calls.push({ el: this, frames, options });
    return { finished: Promise.resolve(), cancel: () => {}, onfinish: null, oncancel: null };
  };
});

afterEach(() => {
  proto.animate = before;
});

function pointer(type: string, target: Element, init: PointerEventInit = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 10, clientY: 10, pointerType: "mouse", ...init }));
}

describe("rippleGeometry", () => {
  it("centres the wave on the press and reaches the farthest corner", () => {
    const box = { left: 100, top: 50, width: 80, height: 40 };
    expect(rippleGeometry(box, 100, 50)).toEqual({ x: 0, y: 0, size: Math.hypot(80, 40) * 2 });
    const mid = rippleGeometry(box, 140, 70);
    expect(mid.x).toBe(40);
    expect(mid.y).toBe(20);
    expect(mid.size).toBeCloseTo(Math.hypot(40, 20) * 2);
  });

  it("clamps a press outside the box to its edge", () => {
    expect(rippleGeometry({ left: 0, top: 0, width: 10, height: 10 }, -5, 20)).toMatchObject({ x: 0, y: 10 });
  });
});

describe("targets", () => {
  it("finds the nearest state-layer host and squish element, but not disabled ones", () => {
    document.body.innerHTML = `
      <button class="squish" id="card"><span class="sl" id="art"><img id="img"></span><span id="label"></span></button>
      <button class="sl squish" id="off" disabled><span id="inner"></span></button>`;
    const $ = (id: string) => document.getElementById(id)!;
    expect(rippleHost($("img"))).toBe($("art"));
    expect(rippleHost($("label"))).toBeNull();
    expect(squishTarget($("img"))).toBe($("card"));
    expect(squishTarget($("label"))).toBe($("card"));
    expect(rippleHost($("inner"))).toBeNull();
    expect(squishTarget($("inner"))).toBeNull();
  });

  it("reads --squish, falling back to 0.96", () => {
    document.body.innerHTML = `<button class="squish" id="a"></button><button class="squish" id="b" style="--squish: .92"></button>`;
    expect(squishScale(document.getElementById("a")!)).toBe(0.96);
    expect(squishScale(document.getElementById("b")!)).toBe(0.92);
  });
});

describe("installPressFeedback", () => {
  it("spreads a ripple inside the host and squishes the press target, then springs back", async () => {
    document.body.innerHTML = `<button class="btn sl squish" id="b"><span id="t">go</span></button>`;
    const off = installPressFeedback(document);
    const button = document.getElementById("b")!;
    pointer("pointerdown", document.getElementById("t")!);
    const ripple = button.querySelector(".ripple");
    expect(ripple).not.toBeNull();
    expect(ripple!.getAttribute("aria-hidden")).toBe("true");
    expect(ripple!.querySelector(".ripple-wave")).not.toBeNull();
    // The wave grows (transform) and the button gives (scale) — nothing else.
    const squish = calls.find((call) => call.el === button)!;
    expect(squish.frames.at(-1)).toEqual({ scale: "0.96" });
    pointer("pointerup", button);
    const back = calls.filter((call) => call.el === button).at(-1)!;
    expect(back.frames.at(-1)).toEqual({ scale: "1" });
    off();
  });

  it("does nothing with Animations off", () => {
    document.documentElement.classList.add("no-motion");
    document.body.innerHTML = `<button class="sl squish" id="b"></button>`;
    const off = installPressFeedback(document);
    pointer("pointerdown", document.getElementById("b")!);
    expect(document.querySelector(".ripple")).toBeNull();
    expect(calls).toHaveLength(0);
    off();
  });

  it("does nothing under a reduced-motion preference", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce") }));
    try {
      document.body.innerHTML = `<button class="sl squish" id="b"></button>`;
      const off = installPressFeedback(document);
      pointer("pointerdown", document.getElementById("b")!);
      expect(document.querySelector(".ripple")).toBeNull();
      expect(calls).toHaveLength(0);
      off();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores other buttons and stops listening once uninstalled", () => {
    document.body.innerHTML = `<button class="sl" id="b"></button>`;
    const off = installPressFeedback(document);
    pointer("pointerdown", document.getElementById("b")!, { button: 2 });
    expect(document.querySelector(".ripple")).toBeNull();
    off();
    pointer("pointerdown", document.getElementById("b")!);
    expect(document.querySelector(".ripple")).toBeNull();
  });

  it("waits a moment on touch (it may be a scroll), but a quick tap still ripples", () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = `<button class="sl" id="b"></button>`;
      const off = installPressFeedback(document);
      const button = document.getElementById("b")!;
      pointer("pointerdown", button, { pointerType: "touch" });
      expect(button.querySelector(".ripple")).toBeNull();
      pointer("pointercancel", button, { pointerType: "touch" });
      vi.advanceTimersByTime(200);
      expect(button.querySelector(".ripple")).toBeNull();
      pointer("pointerdown", button, { pointerType: "touch" });
      pointer("pointerup", button, { pointerType: "touch" });
      expect(button.querySelector(".ripple")).not.toBeNull();
      off();
    } finally {
      vi.useRealTimers();
    }
  });
});
