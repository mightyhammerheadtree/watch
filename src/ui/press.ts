// Press feedback for the whole app, installed once on the document:
//  - a ripple that spreads from the pointer inside any `.sl` / `.sl-press`
//    element (the state-layer classes in src/styles/interaction.css), clipped
//    to its shape;
//  - a squish: a `.squish` element gives a little (to --squish, 0.96 by
//    default) and springs back on release.
// Both are skipped with Animations off or under reduced motion. They animate
// transform/scale and opacity only, so nothing around them moves.
import { useEffect } from "react";
import { canAnimate, SPRING_DURATION, springEasing } from "./motion";

export const RIPPLE_SELECTOR = ".sl, .sl-press";
export const SQUISH_SELECTOR = ".squish";
const DEFAULT_SQUISH = 0.96;
const PRESS_IN_MS = 90;
const RIPPLE_GROW_MS = 380;
const RIPPLE_FADE_MS = 220;
// The wave is the pressed state layer's 12% of ink.
const RIPPLE_OPACITY = 0.12;
// A touch may turn out to be a scroll: wait this long before showing anything.
const TOUCH_DELAY_MS = 70;

/** A disabled control (or one inside a disabled fieldset) gives no feedback. */
function isDisabled(el: Element): boolean {
  return el.matches(":disabled, [aria-disabled='true']");
}

/** The element a press at `target` ripples in, if any. */
export function rippleHost(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const host = target.closest<HTMLElement>(RIPPLE_SELECTOR);
  return host && !isDisabled(host) ? host : null;
}

/** The element a press at `target` squishes, if any. */
export function squishTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(SQUISH_SELECTOR);
  return el && !isDisabled(el) ? el : null;
}

/**
 * Where the ripple starts and how big it grows, relative to the host's box:
 * a circle centred on the press that reaches the farthest corner.
 */
export function rippleGeometry(box: { left: number; top: number; width: number; height: number }, x: number, y: number) {
  const px = Math.min(Math.max(x - box.left, 0), box.width);
  const py = Math.min(Math.max(y - box.top, 0), box.height);
  const radius = Math.hypot(Math.max(px, box.width - px), Math.max(py, box.height - py));
  return { x: px, y: py, size: radius * 2 };
}

/** The squish scale for an element: its --squish, else 0.96. */
export function squishScale(el: Element): number {
  const value = parseFloat(getComputedStyle(el).getPropertyValue("--squish"));
  return value > 0 && value <= 1 ? value : DEFAULT_SQUISH;
}

type Press = { release: () => void };

function startRipple(host: HTMLElement, x: number, y: number): Press {
  const box = host.getBoundingClientRect();
  const { x: cx, y: cy, size } = rippleGeometry(box, x, y);
  // The wrapper clips the wave to the host's shape (border-radius: inherit).
  const clip = document.createElement("span");
  clip.className = "ripple";
  clip.setAttribute("aria-hidden", "true");
  const wave = document.createElement("span");
  wave.className = "ripple-wave";
  wave.style.cssText = `left:${cx - size / 2}px;top:${cy - size / 2}px;width:${size}px;height:${size}px`;
  clip.append(wave);
  host.append(clip);
  const grow = wave.animate(
    [{ transform: "scale(.15)", opacity: 0 }, { opacity: RIPPLE_OPACITY, offset: 0.25 }, { transform: "scale(1)", opacity: RIPPLE_OPACITY }],
    { duration: RIPPLE_GROW_MS, easing: "cubic-bezier(.2, 0, 0, 1)", fill: "forwards" },
  );
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      // Let the wave finish spreading, then fade it out.
      const fade = () => {
        const out = wave.animate([{ opacity: RIPPLE_OPACITY }, { opacity: 0 }], { duration: RIPPLE_FADE_MS, easing: "linear", fill: "forwards" });
        out.onfinish = () => clip.remove();
        out.oncancel = () => clip.remove();
      };
      grow.finished.then(fade, () => clip.remove());
    },
  };
}

const squished = new WeakMap<HTMLElement, Animation>();

function startSquish(el: HTMLElement): Press {
  squished.get(el)?.cancel();
  const press = el.animate([{ scale: "1" }, { scale: String(squishScale(el)) }], {
    duration: PRESS_IN_MS,
    easing: "ease-out",
    fill: "forwards",
  });
  squished.set(el, press);
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      // Spring back from wherever the press got to.
      const now = getComputedStyle(el).scale;
      const from = now && now !== "none" ? now : "1";
      press.cancel();
      const back = el.animate([{ scale: from }, { scale: "1" }], { duration: SPRING_DURATION, easing: springEasing() });
      squished.set(el, back);
    },
  };
}

/** Installs the press feedback on a document. Returns the uninstaller. */
export function installPressFeedback(doc: Document = document): () => void {
  let active: Press[] = [];
  let pending: { timer: ReturnType<typeof setTimeout>; start: () => void } | undefined;

  const releaseAll = () => {
    if (pending) clearTimeout(pending.timer);
    pending = undefined;
    for (const press of active) press.release();
    active = [];
  };
  // A quick tap lifts before the touch delay is up: show its ripple anyway.
  const onUp = () => {
    pending?.start();
    releaseAll();
  };

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || !canAnimate()) return;
    releaseAll();
    const host = rippleHost(event.target);
    const squish = squishTarget(event.target);
    if (!host && !squish) return;
    const start = () => {
      if (pending) clearTimeout(pending.timer);
      pending = undefined;
      if (host) active.push(startRipple(host, event.clientX, event.clientY));
      if (squish) active.push(startSquish(squish));
    };
    if (event.pointerType === "touch") pending = { timer: setTimeout(start, TOUCH_DELAY_MS), start };
    else start();
  };

  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("pointerup", onUp, true);
  doc.addEventListener("pointercancel", releaseAll, true);
  doc.addEventListener("dragstart", releaseAll, true);
  return () => {
    releaseAll();
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("pointerup", onUp, true);
    doc.removeEventListener("pointercancel", releaseAll, true);
    doc.removeEventListener("dragstart", releaseAll, true);
  };
}

/** Press feedback for the app (mount once, in App). */
export function usePressFeedback(): void {
  useEffect(() => installPressFeedback(document), []);
}
