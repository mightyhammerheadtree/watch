// Ink that reads on a given fill: dark on light colours, white on dark ones
// (WCAG relative luminance). Used for the check on an accent swatch.
export const DARK_INK = "#0a0a0a";
export const LIGHT_INK = "#ffffff";

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a #rgb / #rrggbb colour, or null if it is not one. */
export function luminance(hex: string): number | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const digits = m[1]!.length === 3 ? [...m[1]!].map((d) => d + d).join("") : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
  return 0.2126 * channel(r!) + 0.7152 * channel(g!) + 0.0722 * channel(b!);
}

/** The ink with the better contrast on `hex` (dark when it cannot be read). */
export function inkOn(hex: string): string {
  const l = luminance(hex);
  if (l === null) return DARK_INK;
  // Contrast against white vs. against near-black: pick the larger.
  return (1.05 / (l + 0.05)) > ((l + 0.05) / 0.05) ? LIGHT_INK : DARK_INK;
}
