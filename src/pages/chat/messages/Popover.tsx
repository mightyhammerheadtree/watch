// A floating panel fixed to the viewport next to an anchor (a button's rect or
// a point), flipped to stay on screen. Escape and an outside press close it.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type Anchor = DOMRect | { x: number; y: number };

const EDGE = 8;

export function Popover({
  anchor,
  onClose,
  children,
  className,
  placement = "above",
  label,
}: {
  anchor: Anchor;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** Preferred side; flips when there is no room. */
  placement?: "above" | "below" | "right" | "left";
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = "x" in anchor && !("width" in anchor) ? { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0, height: 0 } : (anchor as DOMRect);
    let left: number;
    let top: number;
    if (placement === "right" || placement === "left") {
      const fitsRight = rect.right + 8 + width <= vw - EDGE;
      left = (placement === "right" ? fitsRight : rect.left - 8 - width < EDGE) ? rect.right + 8 : rect.left - 8 - width;
      top = rect.top;
    } else {
      const fitsAbove = rect.top - 8 - height >= EDGE;
      top = (placement === "above" ? fitsAbove : rect.bottom + 8 + height > vh - EDGE && fitsAbove) ? rect.top - 8 - height : rect.bottom + 8;
      left = rect.right - width;
    }
    setPos({ left: Math.max(EDGE, Math.min(left, vw - EDGE - width)), top: Math.max(EDGE, Math.min(top, vh - EDGE - height)) });
  }, [anchor, placement]);

  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target) && !(event.target instanceof Element && event.target.closest(".chat-menu"))) close.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
      }
    };
    // Deferred so the press that opened the popover doesn't close it.
    const timer = setTimeout(() => document.addEventListener("pointerdown", onDown, true));
    document.addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const root = document.getElementById("overlay-root") ?? document.body;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={["chat-popover", className ?? ""].filter(Boolean).join(" ")}
      style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
    >
      {children}
    </div>,
    root,
  );
}
