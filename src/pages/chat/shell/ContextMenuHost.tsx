// The one context menu of the chat: whatever chatUiStore.menu holds, drawn at
// the pointer like Discord's, in the Select menu's frosted dark look. Submenus
// open to the side, checkbox rows toggle in place (the menu stays open for
// the next one), and every list flips to stay inside the window.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../../ui/Icon";
import { closeMenu, useChatUi, type MenuEntry } from "../state";

const EDGE = 8;

type Anchor = { kind: "point"; x: number; y: number } | { kind: "row"; rect: DOMRect };

const isSeparator = (entry: MenuEntry): entry is { separator: true } => "separator" in entry;
const isSubmenu = (entry: MenuEntry): entry is { label: string; submenu: MenuEntry[] } => "submenu" in entry;
const isCheckbox = (entry: MenuEntry): entry is { label: string; checked: boolean; onSelect: () => void } => "checked" in entry;
const isEnabled = (entry: MenuEntry) => !isSeparator(entry) && !("disabled" in entry && entry.disabled);

// Each menu instance gets its own key, so opening a new menu while one is up
// starts from a clean slate (no stale highlight or open submenu).
const keys = new WeakMap<object, number>();
let nextKey = 1;
const keyOf = (menu: object) => {
  let key = keys.get(menu);
  if (!key) keys.set(menu, (key = nextKey++));
  return key;
};

export function ContextMenuHost() {
  const menu = useChatUi((s) => s.menu);

  useEffect(() => {
    if (!menu) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inside = (target: EventTarget | null) => target instanceof Node && Boolean((target instanceof Element ? target : target.parentElement)?.closest(".chat-menu"));
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) closeMenu();
    };
    // Scrolling anything under the menu moves its anchor away; a menu's own
    // scroll (a long role list) keeps it.
    const onScroll = (event: Event) => {
      if (!inside(event.target)) closeMenu();
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
      if (opener?.isConnected && !document.activeElement?.closest(".chat-menu")) opener.focus({ preventScroll: true });
    };
  }, [menu]);

  if (!menu) return null;
  const root = document.getElementById("overlay-root") ?? document.body;
  return createPortal(
    <MenuList key={keyOf(menu)} entries={menu.entries} anchor={{ kind: "point", x: menu.x, y: menu.y }} onBack={closeMenu} />,
    root,
  );
}

type MenuListProps = {
  entries: MenuEntry[];
  anchor: Anchor;
  /** Escape / ArrowLeft: the root closes the whole menu, a submenu hands focus back. */
  onBack: () => void;
  /** Submenus opened from the keyboard start on their first item. */
  focusFirst?: boolean;
};

function MenuList({ entries, anchor, onBack, focusFirst = false }: MenuListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ index: number; rect: DOMRect; keyboard: boolean } | null>(null);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Measured before paint, then flipped: left of the pointer when it would
  // run off the right edge, above it when it would run off the bottom.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left: number;
    let top: number;
    if (anchor.kind === "point") {
      left = anchor.x + width > vw - EDGE ? anchor.x - width : anchor.x;
      top = anchor.y + height > vh - EDGE ? anchor.y - height : anchor.y;
    } else {
      left = anchor.rect.right + 4 + width > vw - EDGE ? anchor.rect.left - 4 - width : anchor.rect.right + 4;
      top = anchor.rect.top - 6;
      if (top + height > vh - EDGE) top = vh - EDGE - height;
    }
    setPos({
      left: Math.max(EDGE, Math.min(left, vw - EDGE - width)),
      top: Math.max(EDGE, top),
    });
  }, [anchor]);

  // Entries are fixed for a menu instance, so this runs once per list.
  useEffect(() => {
    if (focusFirst) {
      const first = entries.findIndex(isEnabled);
      if (first >= 0) focusItem(first);
      return;
    }
    listRef.current?.focus({ preventScroll: true });
  }, []);

  function focusItem(index: number) {
    setActive(index);
    itemRefs.current[index]?.focus({ preventScroll: true });
  }

  function step(from: number, by: 1 | -1) {
    const count = entries.length;
    for (let i = 1; i <= count; i++) {
      const index = (((from + by * i) % count) + count) % count;
      const entry = entries[index];
      if (entry && isEnabled(entry)) return index;
    }
    return -1;
  }

  function openSub(index: number, keyboard: boolean) {
    const el = itemRefs.current[index];
    if (!el) return;
    setSub({ index, rect: el.getBoundingClientRect(), keyboard });
  }

  function choose(index: number, keyboard: boolean) {
    const entry = entries[index];
    if (!entry || !isEnabled(entry)) return;
    if (isSubmenu(entry)) {
      openSub(index, keyboard);
      return;
    }
    if (isCheckbox(entry)) {
      setChecked((map) => ({ ...map, [index]: !(map[index] ?? entry.checked) }));
      entry.onSelect();
      return;
    }
    if (isSeparator(entry)) return;
    closeMenu();
    entry.onSelect();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keys inside an open submenu belong to it, not to this list.
    if (event.target instanceof Element && event.target.closest(".chat-menu") !== listRef.current) return;
    const from = active;
    switch (event.key) {
      case "ArrowDown":
        focusItem(step(from < 0 ? -1 : from, 1));
        break;
      case "ArrowUp":
        focusItem(step(from < 0 ? entries.length : from, -1));
        break;
      case "Home":
        focusItem(step(-1, 1));
        break;
      case "End":
        focusItem(step(entries.length, -1));
        break;
      case "ArrowRight": {
        const entry = entries[from];
        if (entry && isSubmenu(entry)) openSub(from, true);
        else return;
        break;
      }
      case "Enter":
      case " ":
        if (from >= 0) choose(from, true);
        break;
      case "ArrowLeft":
      case "Escape":
        onBack();
        break;
      case "Tab":
        closeMenu();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  const subEntry = sub ? entries[sub.index] : undefined;
  return (
    <div
      ref={listRef}
      role="menu"
      tabIndex={-1}
      className="chat-menu surface-dark glass-surface"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry, index) => {
        if (isSeparator(entry)) return <div key={index} role="separator" className="chat-menu-sep" />;
        const disabled = !isEnabled(entry);
        const danger = "danger" in entry && entry.danger;
        const icon = "icon" in entry ? entry.icon : undefined;
        const isChecked = isCheckbox(entry) ? (checked[index] ?? entry.checked) : undefined;
        const cls = ["chat-menu-item", index === active ? "is-active" : "", danger ? "is-danger" : "", sub?.index === index ? "is-open" : ""]
          .filter(Boolean)
          .join(" ");
        return (
          <button
            key={index}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role={isCheckbox(entry) ? "menuitemcheckbox" : "menuitem"}
            aria-checked={isChecked}
            aria-haspopup={isSubmenu(entry) ? "menu" : undefined}
            aria-expanded={isSubmenu(entry) ? sub?.index === index : undefined}
            aria-disabled={disabled || undefined}
            tabIndex={-1}
            className={cls}
            data-menu-index={index}
            onPointerEnter={() => {
              if (disabled) return;
              setActive(index);
              itemRefs.current[index]?.focus({ preventScroll: true });
              if (isSubmenu(entry)) openSub(index, false);
              else setSub(null);
            }}
            onClick={() => choose(index, false)}
          >
            <span className="chat-menu-label">{entry.label}</span>
            {isCheckbox(entry) ? (
              <span className={`chat-menu-check${isChecked ? " is-on" : ""}`} aria-hidden="true">
                {isChecked && <Icon name="check" size={12} />}
              </span>
            ) : isSubmenu(entry) ? (
              <Icon name="chevron-right" size={14} className="chat-menu-icon" />
            ) : (
              icon && <Icon name={icon} size={16} className="chat-menu-icon" />
            )}
          </button>
        );
      })}
      {sub && subEntry && isSubmenu(subEntry) && (
        <MenuList
          key={sub.index}
          entries={subEntry.submenu}
          anchor={{ kind: "row", rect: sub.rect }}
          focusFirst={sub.keyboard}
          onBack={() => {
            const index = sub.index;
            setSub(null);
            focusItem(index);
          }}
        />
      )}
    </div>
  );
}
