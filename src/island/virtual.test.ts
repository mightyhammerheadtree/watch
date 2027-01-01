import { layoutRows, visibleRange } from "./virtual";

it("stacks rows with a gap and reports the total height", () => {
  expect(layoutRows([42, 26, 42], 2)).toEqual({ offsets: [0, 44, 72], total: 114 });
  expect(layoutRows([], 2)).toEqual({ offsets: [], total: 0 });
});

it("renders only the visible window plus overscan", () => {
  const heights = Array.from({ length: 200 }, () => 42);
  const { offsets } = layoutRows(heights, 2);
  // 440px of viewport at 44px pitch shows rows 0-9 (row 10 starts at 440).
  expect(visibleRange(offsets, heights, 0, 440, 6)).toEqual({ start: 0, end: 16 });
  // Scrolled to row 50: rows 50-59 visible, plus 6 either side.
  expect(visibleRange(offsets, heights, 50 * 44, 440, 6)).toEqual({ start: 44, end: 66 });
  // A half-visible row at the top still counts.
  expect(visibleRange(offsets, heights, 50 * 44 + 30, 440, 0)).toEqual({ start: 50, end: 61 });
  expect(visibleRange(offsets, heights, 199 * 44, 440, 6)).toEqual({ start: 193, end: 200 });
});

it("handles mixed heights and an empty list", () => {
  const heights = [26, 42, 42, 26, 42];
  const { offsets } = layoutRows(heights, 2);
  expect(visibleRange(offsets, heights, 0, 50, 0)).toEqual({ start: 0, end: 2 });
  expect(visibleRange([], [], 0, 400, 6)).toEqual({ start: 0, end: 0 });
});
