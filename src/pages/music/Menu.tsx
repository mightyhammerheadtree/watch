// A small action menu (the "more" button on songs and lists), drawn like the
// Select menu: fixed to the viewport, frosted, flipping above its button when
// there is no room below. Items can open a second page in place (add to
// playlist), with a back item at the top.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../ui/Icon";
import { IconButton } from "../../ui/IconButton";

export type MenuItem =
  | { label: string; icon?: IconName; danger?: boolean; onSelect: () => void }
  | { label: string; icon?: IconName; submenu: () => MenuItem[] };

const GAP = 6;
const WIDTH = 220;

type Box = { left: number; top?: number; bottom?: number; maxHeight: number };

export function MenuButton({ items, label, className }: { items: () => MenuItem[]; label: string; className?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [stack, setStack] = useState<MenuItem[][]>([]);
  const [highlighted, setHighlighted] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const page = stack.at(-1) ?? [];
  const rows = stack.length > 1 ? [{ label: "back", icon: "arrow-left" as const, onSelect: () => setStack((s) => s.slice(0, -1)) }, ...page] : page;

  const close = (refocus = false) => {
    setOpen(false);
    setStack([]);
    if (refocus) button.current?.focus();
  };

  const choose = (item: MenuItem | undefined) => {
    if (!item) return;
    if ("submenu" in item) {
      setStack((s) => [...s, item.submenu()]);
      setHighlighted(0);
      return;
    }
    if (item.label === "back") {
      item.onSelect();
      setHighlighted(0);
      return;
    }
    close(true);
    item.onSelect();
  };

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const rect = button.current.getBoundingClientRect();
    const natural = menu.current?.scrollHeight ?? 240;
    const below = window.innerHeight - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const flip = below < natural && above > below;
    const left = Math.max(8, Math.min(rect.right - WIDTH, window.innerWidth - WIDTH - 8));
    setBox({
      left,
      maxHeight: Math.max(120, flip ? above : below),
      ...(flip ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
    });
  }, [open, rows.length]);

  useEffect(() => {
    if (!open) {
      setBox(null);
      return;
    }
    menu.current?.focus();
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (button.current?.contains(target) || menu.current?.contains(target)) return;
      close();
    };
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlighted((i) => (i + step + rows.length) % rows.length);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(rows[highlighted]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (stack.length > 1) setStack((s) => s.slice(0, -1));
      else close(true);
    } else if (event.key === "Tab") {
      close();
    }
  }

  const style: CSSProperties = box ? { left: box.left, width: WIDTH, top: box.top, bottom: box.bottom, maxHeight: box.maxHeight } : { visibility: "hidden" };
  const root = document.getElementById("overlay-root") ?? document.body;

  return (
    <>
      <IconButton
        ref={button}
        icon="more"
        label={label}
        size="sm"
        className={["music-more", className ?? ""].filter(Boolean).join(" ")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          if (open) return close();
          setStack([items()]);
          setHighlighted(0);
          setOpen(true);
        }}
      />
      {open &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            tabIndex={-1}
            aria-label={label}
            className={["select-menu", "music-menu", "surface-dark", "glass-surface", box?.bottom !== undefined ? "is-above" : ""].filter(Boolean).join(" ")}
            style={style}
            onKeyDown={onKeyDown}
            onClick={(event) => event.stopPropagation()}
          >
            {rows.map((item, index) => (
              <div
                key={`${stack.length}:${index}`}
                role="menuitem"
                className={["select-option", "music-menu-item", "sl-press", index === highlighted ? "is-highlighted" : "", "danger" in item && item.danger ? "is-danger" : ""]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => choose(item)}
                onMouseMove={() => setHighlighted(index)}
              >
                {item.icon && <Icon name={item.icon} size={16} />}
                <span className="music-menu-label">{item.label}</span>
                {"submenu" in item && <Icon name="chevron-right" size={14} />}
              </div>
            ))}
          </div>,
          root,
        )}
    </>
  );
}
