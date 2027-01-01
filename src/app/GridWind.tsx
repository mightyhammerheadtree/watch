// Wind through the grid: one canvas under the page, ported from the approved
// v6 render. Cells of the 14px grid that the pointer passes light up very
// faintly and fade, and one gust crosses the page once per load. Monochrome
// cells only. Off with Animations off, under reduced motion or with the grid
// off; paused while the tab is hidden; and idle (no frames at all) once every
// cell has faded.
import { useEffect, useRef } from "react";
import { useSettings } from "../stores/settings";
import { useReducedMotion } from "../ui/motion";

const CELL = 14;
// The brightest a cell gets, and how fast it fades per frame.
const PEAK = 0.055;
const DECAY = 0.94;

/** The guard, kept pure so it is testable. */
export function windAllowed({ animations, showGrid, reducedMotion }: { animations: boolean; showGrid: boolean; reducedMotion: boolean }): boolean {
  return animations && showGrid && !reducedMotion;
}

// One gust per page load, not per mount (turning the grid off and on again
// does not replay it).
let gustDone = false;

export function GridWind({ paused = false }: { paused?: boolean }) {
  const { animations, showGrid } = useSettings();
  const reducedMotion = useReducedMotion();
  const allowed = windAllowed({ animations, showGrid, reducedMotion });
  const canvas = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  const wakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) wakeRef.current();
  }, [paused]);

  useEffect(() => {
    const cv = canvas.current;
    if (!allowed || !cv) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = cv.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    const draw = ctx;

    let width = 0;
    let height = 0;
    let cols = 0;
    let heat = new Float32Array(0);
    // Never larger than the viewport, so it stays cheap.
    const size = () => {
      const dpr = devicePixelRatio || 1;
      width = innerWidth;
      height = innerHeight;
      cv.width = Math.round(width * dpr);
      cv.height = Math.round(height * dpr);
      draw.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(width / CELL);
      heat = new Float32Array(cols * Math.ceil(height / CELL));
    };
    size();

    const warm = (x: number, y: number, r: number, amount: number) => {
      const cx = Math.floor(x / CELL);
      const cy = Math.floor(y / CELL);
      const rows = heat.length / cols;
      for (let j = -r; j <= r; j++) {
        for (let i = -r; i <= r; i++) {
          const gx = cx + i;
          const gy = cy + j;
          if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;
          const d = Math.hypot(i, j);
          if (d > r) continue;
          const k = gy * cols + gx;
          heat[k] = Math.min(1, heat[k]! + amount * (1 - d / (r + 0.5)));
        }
      }
    };

    // Marked done when it starts to blow, not here: StrictMode mounts,
    // cleans up and mounts again before the first frame.
    let gust = gustDone ? -1 : 0;
    let frameId = 0;
    let running = false;

    // The gust waits for the launch screen to start fading, or it would
    // cross the page unseen behind it.
    const splash = document.getElementById("launch-screen");
    const splashUp = () => Boolean(splash?.isConnected && !splash.classList.contains("is-leaving"));
    let watcher: MutationObserver | null = null;
    if (gust === 0 && splash && splashUp() && typeof MutationObserver === "function") {
      watcher = new MutationObserver(() => {
        if (splashUp()) return;
        watcher?.disconnect();
        wake();
      });
      watcher.observe(splash, { attributes: true, attributeFilter: ["class"] });
    }
    const gusting = () => gust >= 0 && !splashUp();

    const frame = () => {
      // Paused (the browser is showing): stop here; unpausing wakes it again.
      if (pausedRef.current) {
        running = false;
        return;
      }
      if (gusting()) {
        gustDone = true;
        if (gust < width + 200) {
          const y = height * 0.62 + Math.sin(gust / 140) * 60;
          warm(gust, y, 3, 0.5);
          warm(gust - 40, y - 26, 2, 0.3);
          gust += 18;
        } else {
          gust = -1;
        }
      }
      draw.clearRect(0, 0, width, height);
      // The ink follows the appearance: white cells on dark, black on light.
      const ink = document.documentElement.getAttribute("data-appearance") === "light" ? "0,0,0" : "255,255,255";
      let lit = false;
      for (let k = 0; k < heat.length; k++) {
        const h = heat[k]!;
        if (h < 0.01) {
          heat[k] = 0;
          continue;
        }
        lit = true;
        draw.fillStyle = `rgba(${ink},${(h * PEAK).toFixed(4)})`;
        draw.fillRect((k % cols) * CELL + 1, Math.floor(k / cols) * CELL + 1, CELL - 1, CELL - 1);
        heat[k] = h * DECAY;
      }
      if (lit || gusting()) frameId = requestAnimationFrame(frame);
      else running = false;
    };

    const wake = () => {
      if (running || document.hidden || pausedRef.current) return;
      running = true;
      frameId = requestAnimationFrame(frame);
    };
    const sleep = () => {
      cancelAnimationFrame(frameId);
      running = false;
    };
    wakeRef.current = wake;

    let lastX: number | null = null;
    let lastY = 0;
    const onMove = (event: PointerEvent) => {
      if (pausedRef.current) {
        lastX = null;
        return;
      }
      if (lastX !== null) {
        const steps = Math.ceil(Math.hypot(event.clientX - lastX, event.clientY - lastY) / CELL);
        for (let s = 1; s <= steps; s++) warm(lastX + ((event.clientX - lastX) * s) / steps, lastY + ((event.clientY - lastY) * s) / steps, 2, 0.35);
      }
      lastX = event.clientX;
      lastY = event.clientY;
      wake();
    };
    const onVisibility = () => (document.hidden ? sleep() : wake());
    const onResize = () => {
      size();
      wake();
    };

    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    wake();

    return () => {
      sleep();
      watcher?.disconnect();
      wakeRef.current = () => {};
      removeEventListener("pointermove", onMove);
      removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [allowed]);

  if (!allowed) return null;
  return <canvas ref={canvas} className="grid-wind" aria-hidden="true" />;
}

export function resetForTests(): void {
  gustDone = false;
}
