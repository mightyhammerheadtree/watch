// Keyboard navigation for the Select listbox, ported from assets/js/b.dropdown.js.
// Returns the next highlighted index; moves stop at either end rather than wrapping.
export function nextIndex(current: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 ? 0 : Math.min(current + 1, count - 1);
  if (key === "ArrowUp") return current < 0 ? 0 : Math.max(current - 1, 0);
  return current;
}
