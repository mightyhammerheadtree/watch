import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { nextIndex } from "./select-logic";
import "./ui.css";

// Styled listbox ported from assets/js/b.dropdown.js. The native popup is drawn
// by the OS and cannot be styled, so this draws a trigger and a menu instead.
const MENU_GAP = 6;
const MENU_MAX_HEIGHT = 300;

type Option<T> = { value: T; label: string };

type SelectProps<T> = {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  label: string;
  id?: string;
  size?: "md" | "sm";
  className?: string;
  disabled?: boolean;
};

type MenuBox = { left: number; width: number; maxHeight: number; top?: number; bottom?: number };

export function Select<T extends string | number>({
  value, options, onChange, label, id, size = "md", className, disabled,
}: SelectProps<T>) {
  const uid = useId();
  const listId = `${uid}-list`;
  const labelId = `${uid}-label`;
  const valueId = `${uid}-value`;
  const optionId = (index: number) => `${uid}-opt-${index}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const [box, setBox] = useState<MenuBox | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const current = options[selectedIndex];

  function openMenu() {
    if (disabled) return;
    setHighlighted(selectedIndex);
    setOpen(true);
  }

  function close(refocus = false) {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    close(true);
    if (option.value !== value) onChange(option.value);
  }

  // Fixed to the viewport so no scrolling ancestor can clip it; flips above the
  // trigger when there is not enough room below.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - MENU_GAP;
    const above = rect.top - MENU_GAP;
    const natural = Math.min(MENU_MAX_HEIGHT, menuRef.current?.scrollHeight ?? MENU_MAX_HEIGHT);
    const flip = below < natural && above > below;
    const room = Math.max(120, Math.min(MENU_MAX_HEIGHT, flip ? above : below) - 8);
    setBox({
      left: rect.left,
      width: rect.width,
      maxHeight: room,
      ...(flip ? { bottom: window.innerHeight - rect.top + MENU_GAP } : { top: rect.bottom + MENU_GAP }),
    });
  }, [open, options.length]);

  useEffect(() => {
    if (!open) { setBox(null); return; }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    // A fixed menu would drift away from its trigger on scroll or resize.
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && highlighted >= 0) document.getElementById(optionId(highlighted))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, highlighted, box]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      setHighlighted(nextIndex(highlighted, options.length, event.key));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(highlighted);
    } else if (event.key === "Escape") {
      // Stop here so an enclosing Dialog does not close with the menu.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close();
    }
  }

  const style: CSSProperties | undefined = box
    ? { left: box.left, width: box.width, maxHeight: box.maxHeight, top: box.top, bottom: box.bottom }
    : { visibility: "hidden" };

  const root = typeof document === "undefined" ? null : (document.getElementById("overlay-root") ?? document.body);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        className={["select", "sl", size === "sm" ? "is-sm" : "", open ? "is-open" : "", className ?? ""].filter(Boolean).join(" ")}
        aria-labelledby={`${labelId} ${valueId}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && highlighted >= 0 ? optionId(highlighted) : undefined}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span id={labelId} className="sr-only">{label}</span>
        <span id={valueId} className="select-value">{current?.label ?? ""}</span>
        <Icon name="chevron-down" size={16} className="select-chevron" />
      </button>
      {open && root &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className={["select-menu", "surface-dark", "glass-surface", box?.bottom !== undefined ? "is-above" : ""].filter(Boolean).join(" ")}
            style={style}
            onMouseDown={(event) => event.preventDefault()}
          >
            {options.map((option, index) => {
              const selected = index === selectedIndex;
              return (
                <div
                  key={String(option.value)}
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  className={["select-option", "sl-press", selected ? "is-selected" : "", index === highlighted ? "is-highlighted" : ""].filter(Boolean).join(" ")}
                  onClick={() => choose(index)}
                  onMouseMove={() => setHighlighted(index)}
                >
                  <span className="select-option-label">{option.label}</span>
                  {selected && <Icon name="check" size={16} className="select-check" />}
                </div>
              );
            })}
          </div>,
          root,
        )}
    </>
  );
}
