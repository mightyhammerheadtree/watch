// The island: one floating pill at the bottom centre that replaces the
// sidebar. The five sections (home is the breeze logo) and the quick actions as M3-style
// navigation items; the item under the pointer or keyboard springs open into
// its label, and one active indicator slides between sections.
// Games has no page: it raises the games sheet out of the island instead.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { formatRoute, navigate, openSettings, useRoute, type Route } from "../app/router";
import { asset } from "../lib/asset";
import { openRoblox } from "../pages/browser/blox";
import type { Game } from "../lib/games";
import { useWhatsNewUnseen } from "../stores/announcements";
import { useSettings } from "../stores/settings";
import { openGame, setGamesOpen, setWhatsNew, useUi } from "../stores/ui";
import { Icon, type IconName } from "../ui/Icon";
import { SantaHat } from "../ui/SantaHat";
import { DISCORD_INVITE } from "./discord";
import { GamesSheet } from "./GamesSheet";
import { MiniPlayer } from "../pages/music/MiniPlayer";
import { nextFocusIndex } from "./keys";
import { trackModality } from "./modality";
import { motionOff, SPRING_DURATION, springEasing } from "../ui/motion";
import "./island.css";

type Section = { key: Route["name"]; label: string; icon: IconName; route?: Route };

const SECTIONS: Section[] = [
  { key: "home", label: "home", icon: "house", route: { name: "home" } },
  { key: "games", label: "games", icon: "gamepad-2" },
  { key: "movies", label: "movies", icon: "clapperboard", route: { name: "movies" } },
  { key: "manga", label: "manga", icon: "sushi", route: { name: "manga" } },
  { key: "music", label: "music", icon: "music", route: { name: "music" } },
  { key: "browser", label: "browser", icon: "globe", route: { name: "browser" } },
  { key: "chat", label: "chat", icon: "message-circle", route: { name: "chat" } },
];

// A plain left click routes in place; modified clicks keep the link's own
// behaviour (open in a new tab and so on).
function plainClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

const ITEM = "[data-island-key]";
// How long the sheet takes to drop away once closed (island.css .is-closing).
const SHEET_OUT = 140;

export function Island() {
  const route = useRoute();
  const sheetOpen = useUi((state) => state.gamesOpen);
  const unseen = useWhatsNewUnseen();
  const { christmasMode } = useSettings();
  const nav = useRef<HTMLElement>(null);
  const gamesButton = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  useEffect(trackModality, []);

  const close = () => setGamesOpen(false);

  // The sheet stays mounted (inert, without its id) while it drops away.
  const [leaving, setLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(sheetOpen);
  if (wasOpen !== sheetOpen) {
    setWasOpen(sheetOpen);
    setLeaving(!sheetOpen && !motionOff());
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), SHEET_OUT);
    return () => clearTimeout(timer);
  }, [leaving]);

  // Focus moving anywhere outside the sheet and the island closes it, as an
  // outside press does.
  useEffect(() => {
    if (!sheetOpen) return;
    const onFocusIn = (event: globalThis.FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (nav.current?.contains(target) || document.getElementById("games-sheet")?.contains(target)) return;
      setGamesOpen(false);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [sheetOpen]);

  // Labels open to their measured width, so the spring can overshoot it.
  // Measured again on hover: the font (or disguised glyphs) may have changed.
  const measureLabels = useCallback(() => {
    // The text's own laid-out width (a range ignores the clipping), to the
    // fraction, so the label settles at exactly its natural size.
    nav.current?.querySelectorAll<HTMLElement>(".island-label").forEach((label) => {
      const range = document.createRange();
      range.selectNodeContents(label);
      const width = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect().width : 0;
      label.style.setProperty("--label-w", `${width || label.scrollWidth}px`);
    });
  }, []);
  useLayoutEffect(() => {
    measureLabels();
    let live = true;
    void document.fonts?.ready.then(() => live && measureLabels());
    return () => {
      live = false;
    };
  }, [measureLabels]);

  // Escape closes the sheet from anywhere; focus that was inside it goes
  // back to the games item, so it never drops onto <body>.
  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      const active = document.activeElement;
      const inside = active instanceof HTMLElement && Boolean(active.closest("#games-sheet"));
      setGamesOpen(false);
      if (inside || active === document.body) gamesButton.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  // Going somewhere else (Back, a link on the page) closes the sheet. An old
  // #/games link is the exception: App sends it home with the sheet open.
  const lastRoute = useRef(route.name);
  useEffect(() => {
    if (lastRoute.current !== route.name && lastRoute.current !== "games") setGamesOpen(false);
    lastRoute.current = route.name;
  }, [route.name]);

  // One active indicator: on a route change it slides (and stretches) from the
  // old section to the new one on the bouncy spring, then rests in place.
  const activeKey = SECTIONS.some((section) => section.route && section.key === route.name) ? route.name : null;
  const lastActive = useRef(activeKey);
  useLayoutEffect(() => {
    const from = lastActive.current;
    lastActive.current = activeKey;
    if (!from || !activeKey || from === activeKey || motionOff()) return;
    const root = nav.current;
    const indicator = root?.querySelector<HTMLElement>(".island-indicator");
    const old = root?.querySelector<HTMLElement>(`[data-island-key="${from}"]`);
    if (!indicator || !old || typeof indicator.animate !== "function") return;
    const a = old.getBoundingClientRect();
    const b = (indicator.parentElement ?? indicator).getBoundingClientRect();
    if (!a.width || !b.width) return;
    indicator.animate(
      [{ transform: `translateX(${a.left - b.left}px) scaleX(${a.width / b.width})` }, { transform: "none" }],
      { duration: SPRING_DURATION, easing: springEasing() },
    );
  }, [activeKey]);

  const play = (game: Game) => {
    setGamesOpen(false);
    openGame(game);
  };

  // Hover and keyboard focus widen an item. A mouse click leaves focus behind
  // without :focus-visible, which must not keep the label out.
  const hover = (key: string) => ({
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      measureLabels();
      setHovered(key);
    },
    onPointerLeave: () => setHovered((current) => (current === key ? null : current)),
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (!event.currentTarget.matches(":focus-visible")) return;
      measureLabels();
      setFocused(key);
    },
    onBlur: () => setFocused((current) => (current === key ? null : current)),
  });
  const expanded = (key: string) => hovered === key || (hovered === null && focused === key) || (key === "games" && sheetOpen);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const root = nav.current;
    if (!root) return;
    // Items hidden on narrow screens are skipped.
    const items = [...root.querySelectorAll<HTMLElement>(ITEM)].filter((el) => getComputedStyle(el).display !== "none");
    const current = items.indexOf((event.target as HTMLElement).closest<HTMLElement>(ITEM)!);
    const next = nextFocusIndex(items.length, current, event.key, "horizontal");
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  };

  const cls = (key: string, extra = "") =>
    ["island-item", extra, expanded(key) && "is-expanded"].filter(Boolean).join(" ");

  return (
    <>
      <nav ref={nav} className="island glass-surface" aria-label="breeze" onKeyDown={onKeyDown}>
        {SECTIONS.map((section) => {
          const label = <span className="island-label">{section.label}</span>;
          if (!section.route) {
            return (
              <button
                key={section.key}
                ref={gamesButton}
                type="button"
                className={cls(section.key)}
                aria-expanded={sheetOpen}
                aria-controls={sheetOpen ? "games-sheet" : undefined}
                data-island-key={section.key}
                onClick={() => setGamesOpen(!sheetOpen)}
                {...hover(section.key)}
              >
                <Icon name={section.icon} />
                {label}
              </button>
            );
          }
          const target = section.route;
          const current = route.name === section.key;
          const home = section.key === "home";
          return (
            <a
              key={section.key}
              className={cls(section.key, [current ? "is-active" : "", home ? "island-logo" : ""].filter(Boolean).join(" "))}
              href={formatRoute(target)}
              aria-label={home ? "home" : undefined}
              title={home ? "breeze" : undefined}
              aria-current={current ? "page" : undefined}
              data-island-key={section.key}
              onClick={(event) => {
                if (!plainClick(event)) return;
                event.preventDefault();
                close();
                navigate(target);
              }}
              {...hover(section.key)}
            >
              {current && <span className="island-indicator" aria-hidden="true" />}
              {/* Home is the breeze logo: one item, not a logo beside a house. In Christmas mode it wears a hat. */}
              {home ? (
                <span className="island-logo-mark">
                  <img src={asset("assets/img/fav.webp")} alt="" width={20} height={20} draggable={false} />
                  {christmasMode && <SantaHat className="island-logo-hat" />}
                </span>
              ) : (
                <Icon name={section.icon} />
              )}
              {label}
            </a>
          );
        })}

        {/* Not a page: roblox.com in a browser tab, with how to sign in there. */}
        <button
          type="button"
          className={cls("roblox")}
          data-island-key="roblox"
          onClick={() => {
            close();
            openRoblox();
          }}
          {...hover("roblox")}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path fill="currentColor" fillRule="evenodd" d="M5.08 0 0 18.92 18.92 24 24 5.08ZM13.93 15.35 8.65 13.93 10.07 8.65 15.35 10.07Z" />
          </svg>
          <span className="island-label">roblox</span>
        </button>

        <span className="island-div" aria-hidden="true" />

        {/* On a phone these two live in the settings dialog instead. */}
        <a
          className={cls("discord", "is-discord island-wide-only")}
          href={DISCORD_INVITE}
          target="_blank"
          rel="noopener"
          data-island-key="discord"
          onClick={close}
          {...hover("discord")}
        >
          <Icon name="discord" />
          <span className="island-label">discord</span>
        </a>
        <button
          type="button"
          className={cls("whatsnew", "island-wide-only")}
          aria-label={unseen ? "what's new (unread)" : undefined}
          data-island-key="whatsnew"
          onClick={() => {
            close();
            setWhatsNew(true);
          }}
          {...hover("whatsnew")}
        >
          <span className="island-icon">
            <Icon name="bell" />
            {unseen && <span className="island-dot" aria-hidden="true" />}
          </span>
          <span className="island-label">what’s new</span>
        </button>
        <button
          type="button"
          className={cls("settings")}
          data-island-key="settings"
          onClick={() => {
            close();
            openSettings();
          }}
          {...hover("settings")}
        >
          <Icon name="settings" />
          <span className="island-label">settings</span>
        </button>
        <MiniPlayer lead={<span className="island-div" aria-hidden="true" />} controlProps={(control) => ({ "data-island-key": `np-${control}` })} />
      </nav>

      {(sheetOpen || leaving) && <GamesSheet closing={!sheetOpen} anchor={gamesButton} onPlay={play} onClose={close} />}
    </>
  );
}
