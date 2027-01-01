// Christmas mode's snowfall: one canvas over the page and under the island,
// loaded only while the setting is on (Shell lazy-imports this module). A
// few dozen flakes, all drawn in one path per frame; the loop stops while the
// tab is hidden and is torn down entirely when the layer unmounts. With motion
// off (Animations off or a reduced-motion preference) it paints one still,
// sparser frame and never runs a loop.
import { useEffect, useRef } from "react";

// One flake per this many square pixels of viewport, within these bounds.
const AREA_PER_FLAKE = 24000;
const MIN_FLAKES = 12;
export const MAX_FLAKES = 70;
// A sharper canvas than this costs fill rate for no visible gain on dots.
const MAX_DPR = 1.5;

/** How many flakes a viewport gets; still frames get a third of them. */
export function flakeCount(width: number, height: number, still = false): number {
  const count = Math.min(MAX_FLAKES, Math.max(MIN_FLAKES, Math.round((width * height) / AREA_PER_FLAKE)));
  return still ? Math.ceil(count / 3) : count;
}

type Flake = { x: number; y: number; r: number; speed: number; sway: number; phase: number };

function spawn(width: number, height: number, anywhere: boolean): Flake {
  const r = 0.8 + Math.random() * 1.8;
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : -r * 2,
    r,
    // Bigger flakes are nearer, so they fall faster (px per second).
    speed: 18 + r * 14 + Math.random() * 10,
    sway: 6 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
  };
}

export default function Snow({ still }: { still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    let width = 0;
    let height = 0;
    let flakes: Flake[] = [];
    const size = () => {
      const dpr = Math.min(MAX_DPR, devicePixelRatio || 1);
      width = innerWidth;
      height = innerHeight;
      cv.width = Math.round(width * dpr);
      cv.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = flakeCount(width, height, still);
      flakes = flakes.slice(0, count);
      while (flakes.length < count) flakes.push(spawn(width, height, true));
    };

    const paint = (time: number) => {
      ctx.clearRect(0, 0, width, height);
      // White reads on dark; on light it needs a cool grey to show at all.
      const light = document.documentElement.getAttribute("data-appearance") === "light";
      ctx.fillStyle = light ? "rgba(140, 158, 184, .7)" : "rgba(255, 255, 255, .75)";
      ctx.beginPath();
      for (const flake of flakes) {
        const x = flake.x + Math.sin(time / 1000 + flake.phase) * flake.sway;
        ctx.moveTo(x + flake.r, flake.y);
        ctx.arc(x, flake.y, flake.r, 0, Math.PI * 2);
      }
      ctx.fill();
    };

    size();
    if (still) {
      paint(0);
      const onResize = () => {
        size();
        paint(0);
      };
      addEventListener("resize", onResize);
      return () => removeEventListener("resize", onResize);
    }

    let frameId = 0;
    let last = 0;
    const frame = (time: number) => {
      // Capped, so a long stall (a busy main thread) never jumps the flakes.
      const dt = last ? Math.min(0.05, (time - last) / 1000) : 0;
      last = time;
      for (let i = 0; i < flakes.length; i++) {
        const flake = flakes[i]!;
        flake.y += flake.speed * dt;
        if (flake.y - flake.r > height) flakes[i] = spawn(width, height, false);
      }
      paint(time);
      frameId = requestAnimationFrame(frame);
    };
    const start = () => {
      if (frameId || document.hidden) return;
      last = 0;
      frameId = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(frameId);
      frameId = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    addEventListener("resize", size);
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      stop();
      removeEventListener("resize", size);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [still]);

  return <canvas ref={canvas} className="snow" aria-hidden="true" />;
}
