// The app's motion, for the Web Animations API and for overlays that need to
// stay mounted while they leave. The same curves and durations are the
// --spring-* and --d-* tokens in src/styles/tokens.css.
import { useEffect, useState, useSyncExternalStore } from "react";

// Sampled damped springs (~8% and ~3% overshoot), with cubic-bezier stand-ins
// where the browser has no linear().
export const SPRING_BOUNCY =
  "linear(0, 0.060, 0.202, 0.380, 0.561, 0.723, 0.856, 0.955, 1.023, 1.062, 1.081, 1.083, 1.075, 1.062, 1.047, 1.032, 1.019, 1.009, 1.002, 0.997, 0.994, 0.993, 0.993, 0.994, 0.995, 0.996, 0.998, 0.999, 0.999, 1.000, 1.000, 1.001, 1)";
export const SPRING_SOFT =
  "linear(0, 0.057, 0.188, 0.349, 0.508, 0.651, 0.77, 0.862, 0.929, 0.975, 1.004, 1.02, 1.027, 1.028, 1.026, 1.022, 1.018, 1.013, 1.009, 1.006, 1.003, 1.002, 1.001, 1, 0.999, 0.999, 0.999, 0.999, 1)";
export const SPRING_FALLBACK = "cubic-bezier(.34, 1.56, .64, 1)";
export const SPRING_SOFT_FALLBACK = "cubic-bezier(.34, 1.3, .64, 1)";
export const SPRING_DURATION = 560;
export const SPRING_SOFT_DURATION = 440;
/** Leaving is quicker than arriving, and never overshoots (--d-exit, --ease-exit). */
export const EXIT_DURATION = 140;
export const EXIT_EASING = "cubic-bezier(.4, 0, 1, 1)";

const supports = (curve: string) =>
  typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("transition-timing-function", curve);

/** The bouncy spring where the browser has linear(), else the cubic-bezier stand-in. */
export function springEasing(): string {
  return supports(SPRING_BOUNCY) ? SPRING_BOUNCY : SPRING_FALLBACK;
}

/** The soft spring (small overshoot), for things that travel inside a frame. */
export function softSpringEasing(): string {
  return supports(SPRING_SOFT) ? SPRING_SOFT : SPRING_SOFT_FALLBACK;
}

/** Animations off in settings, or a reduced-motion preference: no movement at all. */
export function motionOff(): boolean {
  if (typeof document === "undefined") return true;
  if (document.documentElement.classList.contains("no-motion")) return true;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Whether an element may be animated from script: motion is on and the
 * browser has the Web Animations API (jsdom has not, so tests run without
 * waiting on exits).
 */
export function canAnimate(): boolean {
  return typeof Element !== "undefined" && typeof Element.prototype.animate === "function" && !motionOff();
}

const REDUCE = "(prefers-reduced-motion: reduce)";

function subscribeReduced(listener: () => void) {
  if (typeof matchMedia !== "function") return () => {};
  const list = matchMedia(REDUCE);
  list.addEventListener?.("change", listener);
  return () => list.removeEventListener?.("change", listener);
}

const readReduced = () => (typeof matchMedia === "function" ? matchMedia(REDUCE).matches : false);

/** The reduced-motion preference, live: re-renders when the device setting changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, readReduced);
}

/**
 * Keeps an overlay mounted for its exit. `closing` is true for `exitMs` after
 * `open` turns false, so the overlay can play its leave animation; with
 * motion off (or no animation support) it unmounts at once.
 */
export function usePresence(open: boolean, exitMs: number = EXIT_DURATION): { mounted: boolean; closing: boolean } {
  const [leaving, setLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setLeaving(!open && canAnimate());
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), exitMs);
    return () => clearTimeout(timer);
  }, [leaving, exitMs]);
  return { mounted: open || leaving, closing: !open && leaving };
}
