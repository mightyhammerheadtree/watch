// The now playing view takes its accent from the cover: the most vivid colour
// that covers a fair part of it, lifted so it reads as a fill on the dark
// backdrop, with ink chosen for contrast. A grey or black-and-white cover has
// no such colour, and keeps the app's own accent.

export type Accent = { fill: string; ink: string };

const HUES = 12;
/** A hue needs at least this share of the cover's weight to count. */
const MIN_SHARE = 0.04;

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = d / (1 - Math.abs(2 * l - 1));
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const h = max === rr ? ((gg - bb) / d + 6) % 6 : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
  return [h / 6, s, l];
}

function toRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = l - c / 2;
  const sextants: [number, number, number][] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]];
  const [r, g, b] = sextants[Math.floor(h * 6) % 6]!;
  return [r + m, g + m, b + m].map((v) => Math.round(v * 255)) as [number, number, number];
}

const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** RGBA pixels (a small draw of the cover) to an accent, or null for a colourless cover. */
export function accentFrom(pixels: Uint8ClampedArray): Accent | null {
  const buckets = Array.from({ length: HUES }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b, a] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!];
    if (a < 128) continue;
    total++;
    const [h, s, l] = toHsl(r, g, b);
    if (l < 0.12 || l > 0.92 || s < 0.2) continue;
    // Vivid and mid-light colours count most.
    const weight = s * (1 - Math.abs(l - 0.5));
    const bucket = buckets[Math.floor(h * HUES) % HUES]!;
    bucket.weight += weight;
    bucket.r += r * weight;
    bucket.g += g * weight;
    bucket.b += b * weight;
  }
  const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (!total || best.weight < total * MIN_SHARE) return null;
  const [h, s, l] = toHsl(best.r / best.weight, best.g / best.weight, best.b / best.weight);
  const fill = toRgb(h, Math.min(s, 0.8), Math.min(0.74, Math.max(0.6, l)));
  return {
    fill: `#${fill.map((v) => v.toString(16).padStart(2, "0")).join("")}`,
    // Whichever ink has more contrast; the two are equal at luminance ~0.18.
    ink: luminance(fill) > 0.18 ? "#0a0a0a" : "#ffffff",
  };
}
