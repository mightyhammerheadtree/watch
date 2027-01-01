// Arrow-key movement, kept pure so it is testable without layout. Clamped,
// not wrapping: wrapping from the end of the island or the bottom of a long
// games grid back to the start would be disorienting.

/** Along a row (the island, `horizontal`) or a column. Home and End jump to the ends. */
export function nextFocusIndex(count: number, current: number, key: string, axis: "vertical" | "horizontal" = "vertical"): number | null {
  if (count === 0) return null;
  const forward = axis === "vertical" ? "ArrowDown" : "ArrowRight";
  const backward = axis === "vertical" ? "ArrowUp" : "ArrowLeft";
  if (key === forward) return current < 0 ? 0 : Math.min(count - 1, current + 1);
  if (key === backward) return current < 0 ? count - 1 : Math.max(0, current - 1);
  if (axis === "horizontal" && key === "Home") return 0;
  if (axis === "horizontal" && key === "End") return count - 1;
  return null;
}

/**
 * Within a grid of `count` cells, `cols` to a row. "above" means the key
 * leaves the grid upwards (from the first row), so the caller can move focus
 * back to whatever sits over it.
 */
export function nextGridIndex(count: number, current: number, key: string, cols: number): number | "above" | null {
  if (count === 0 || current < 0) return null;
  switch (key) {
    case "ArrowRight":
      return Math.min(count - 1, current + 1);
    case "ArrowLeft":
      return Math.max(0, current - 1);
    case "ArrowDown":
      // From the last full row into a shorter last row, land on its last cell.
      return current + cols < count ? current + cols : Math.floor(current / cols) < Math.floor((count - 1) / cols) ? count - 1 : current;
    case "ArrowUp":
      return current < cols ? "above" : current - cols;
    default:
      return null;
  }
}
