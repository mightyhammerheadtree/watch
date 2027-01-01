// A windowed list: only the rows in view (plus overscan) are in the DOM, so
// the games sheet's grid (rows of covers) stays cheap to open, filter and
// scroll however long the catalog gets.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { layoutRows, visibleRange } from "./virtual";

export const ROW_HEIGHT = 38;
export const ROW_GAP = 0;
const OVERSCAN = 6;
// Before the first measurement: enough rows for a tall window.
const GUESS_VIEWPORT = 900;

export type VirtualListHandle = {
  /** Scrolls the row with this key into view and renders it before returning. */
  reveal(key: string): void;
};

type VirtualListProps<T> = {
  ref?: Ref<VirtualListHandle>;
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /** Defaults to ROW_HEIGHT for every row. */
  heightOf?: (item: T) => number;
  /** Extra space after the last row, so it can scroll clear of an edge fade. */
  endPadding?: number;
  /** Scrolls back to the top whenever this changes (a new filter, say). */
  resetKey?: unknown;
  className?: string;
  style?: CSSProperties;
};

export function VirtualList<T>({ ref: handle, items, getKey, renderItem, heightOf, endPadding = 0, resetKey, className, style }: VirtualListProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const heights = useMemo(() => items.map((item) => (heightOf ? heightOf(item) : ROW_HEIGHT)), [items, heightOf]);
  const layout = useMemo(() => layoutRows(heights, ROW_GAP), [heights]);
  const [view, setView] = useState({ top: 0, height: GUESS_VIEWPORT });

  // Scroll events only re-render when the window of rows actually changes.
  const sync = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = { top: el.scrollTop, height: el.clientHeight || GUESS_VIEWPORT };
    setView((prev) => {
      if (prev.height !== next.height) return next;
      const a = visibleRange(layout.offsets, heights, prev.top, prev.height, OVERSCAN);
      const b = visibleRange(layout.offsets, heights, next.top, next.height, OVERSCAN);
      return a.start === b.start && a.end === b.end ? prev : next;
    });
  }, [layout, heights]);

  // Declared before the sync below, so a new filter measures from the top.
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [resetKey]);

  useLayoutEffect(sync, [sync]);

  useImperativeHandle(handle, () => ({
    reveal(key) {
      const el = ref.current;
      const index = items.findIndex((item) => getKey(item) === key);
      if (!el || index < 0) return;
      const top = layout.offsets[index]!;
      const bottom = top + heights[index]!;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;
      flushSync(sync);
    },
  }), [items, getKey, layout, heights, sync]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sync]);

  const { start, end } = visibleRange(layout.offsets, heights, view.top, view.height, OVERSCAN);
  const rows: ReactNode[] = [];
  for (let index = start; index < end; index++) {
    const item = items[index]!;
    rows.push(
      <div key={getKey(item)} className="vlist-row" style={{ top: layout.offsets[index], height: heights[index] }}>
        {renderItem(item)}
      </div>,
    );
  }

  return (
    <div ref={ref} className={["vlist", className].filter(Boolean).join(" ")} style={style} onScroll={sync}>
      <div className="vlist-spacer" style={{ height: layout.total + endPadding }}>
        {rows}
      </div>
    </div>
  );
}
