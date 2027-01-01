// Windowing maths for VirtualList, kept pure so it is testable without layout.

export function layoutRows(heights: readonly number[], gap: number): { offsets: number[]; total: number } {
  const offsets: number[] = [];
  let y = 0;
  for (const [index, height] of heights.entries()) {
    offsets.push(y);
    y += height + (index < heights.length - 1 ? gap : 0);
  }
  return { offsets, total: y };
}

// [start, end) of the rows that intersect the viewport, widened by `overscan`
// rows on each side. Binary search, so a long list costs nothing per scroll.
export function visibleRange(
  offsets: readonly number[],
  heights: readonly number[],
  scrollTop: number,
  viewport: number,
  overscan: number,
): { start: number; end: number } {
  const count = offsets.length;
  if (count === 0) return { start: 0, end: 0 };

  // First row whose bottom edge is below the top of the viewport.
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid]! + heights[mid]! > scrollTop) hi = mid;
    else lo = mid + 1;
  }
  const first = lo;

  // First row that starts at or below the bottom of the viewport.
  const bottom = scrollTop + viewport;
  hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid]! >= bottom) hi = mid;
    else lo = mid + 1;
  }

  return { start: Math.max(0, first - overscan), end: Math.min(count, lo + overscan) };
}
