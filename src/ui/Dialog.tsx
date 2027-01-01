import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton";
import { usePresence } from "./motion";
import "./ui.css";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number | string;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({ open, onClose, title, children, width = 440 }: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Stays up for its exit (a quick scale-down and fade) after `open` drops.
  const { mounted, closing } = usePresence(open);

  // Move focus in on open and hand it back to whatever opened the dialog.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel) {
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      // Prefer content over the close button in the header.
      (items.find((el) => !el.hasAttribute("data-dialog-close")) ?? items[0] ?? panel).focus();
    }
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  if (!mounted) return null;
  const root = document.getElementById("overlay-root") ?? document.body;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (closing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panelRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className={`dialog-scrim${closing ? " is-closing" : ""}`}
      inert={closing}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        // Only a press that starts on the scrim closes, so a text selection
        // released outside the panel does not.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="dialog glass-surface"
        style={{ width }}
      >
        <header className="dialog-head">
          <h2 id={titleId} className="dialog-title">{title}</h2>
          <IconButton icon="x" label="Close" size="sm" iconSize={16} onClick={onClose} data-dialog-close="" />
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </div>,
    root,
  );
}
