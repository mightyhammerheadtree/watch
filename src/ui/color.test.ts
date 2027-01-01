import { DARK_INK, inkOn, LIGHT_INK, luminance } from "./color";

it("measures relative luminance", () => {
  expect(luminance("#000000")).toBe(0);
  expect(luminance("#fff")).toBeCloseTo(1);
  expect(luminance("nope")).toBeNull();
});

it("picks the ink that reads on a swatch", () => {
  expect(inkOn("#ffffff")).toBe(DARK_INK);
  expect(inkOn("#111111")).toBe(LIGHT_INK);
  expect(inkOn("#a9b6c6")).toBe(DARK_INK);
  expect(inkOn("#5865f2")).toBe(LIGHT_INK);
  expect(inkOn("garbage")).toBe(DARK_INK);
});
