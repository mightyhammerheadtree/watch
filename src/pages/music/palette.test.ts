import { accentFrom } from "./palette";

/** `count` pixels of each 0xRRGGBB colour. */
const pixels = (...areas: [colour: number, count: number][]) =>
  new Uint8ClampedArray(areas.flatMap(([c, count]) => Array.from({ length: count }, () => [(c >> 16) & 255, (c >> 8) & 255, c & 255, 255]).flat()));

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

it("picks the vivid colour over larger black and grey areas, lifted to read on the dark backdrop", () => {
  const accent = accentFrom(pixels([0x101010, 500], [0x808080, 300], [0x8a1010, 120]))!;
  const [r, g, b] = channels(accent.fill);
  expect(r).toBeGreaterThan(g + 60);
  expect(r).toBeGreaterThan(b + 60);
  // Lighter than the dark red on the cover, so the fill is not murky.
  expect(r).toBeGreaterThan(0xb0);
  expect(accent.ink).toBe("#0a0a0a");
});

it("gives a colourless cover no accent, so the app's own stays", () => {
  expect(accentFrom(pixels([0x000000, 400], [0xffffff, 200], [0x777777, 300]))).toBeNull();
});

it("puts white ink on a deep blue that dark ink would not read on", () => {
  expect(accentFrom(pixels([0x1020e0, 400]))!.ink).toBe("#ffffff");
});
