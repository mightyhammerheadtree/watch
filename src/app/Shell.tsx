import { lazy, Suspense, useLayoutEffect, useRef, type ComponentType, type ReactNode } from "react";
import { Island } from "../island/Island";
import { useSettings } from "../stores/settings";
import { useUi } from "../stores/ui";
import { canAnimate, SPRING_SOFT_DURATION, softSpringEasing, useReducedMotion } from "../ui/motion";
import { GridWind } from "./GridWind";
import "./Shell.css";

// Christmas mode's snowfall: its own chunk, fetched only once the setting is
// on. A chunk that fails to load is just no snow, never an error screen.
const Snow = lazy<ComponentType<{ still: boolean }>>(() => import("./Snow").catch(() => ({ default: () => null })));

type ShellProps = {
  children: ReactNode;
  banner?: ReactNode;
  /**
   * The page brings its own chrome and fills the window (the browser, whose
   * toolbar has its own close button): no island over it, no space kept for one.
   */
  bare?: boolean;
  /** Changes when another page shows, which settles in (no exit choreography). */
  pageKey?: string;
};

/** The settle a new page arrives with: 6px up, on the soft spring. */
export const PAGE_SETTLE_Y = 6;

// The frame every page mounts into: the background layer, the grid wind, the
// content column (which scrolls on its own) and the island floating over it.
export function Shell({ children, banner, bare = false, pageKey }: ShellProps) {
  const page = useRef<HTMLElement>(null);
  const shown = useRef(pageKey);
  const { christmasMode, animations } = useSettings();
  const reducedMotion = useReducedMotion();
  // Snow only falls over breeze's own pages: never over the browser's proxied
  // pages or chat (bare), nor behind the game or movie player, which cover it
  // anyway and should get every frame.
  const playerOpen = useUi((ui) => ui.gamePlayer !== null || ui.moviePlayer !== null);
  const snowing = christmasMode && !bare && !playerOpen;

  // The first page needs none (the splash covers it). Only `translate`
  // moves (never opacity: an ancestor below full opacity isolates its
  // descendants' backdrop-filter, so glass surfaces would show unfrosted
  // until it ended), and nothing stays set once it ends. (While it runs, the
  // pages' fixed ground layers are placed against the page instead of the
  // window; the page is at least as big as the window, so that never shows.)
  useLayoutEffect(() => {
    if (shown.current === pageKey) return;
    shown.current = pageKey;
    const el = page.current;
    if (!el || !canAnimate()) return;
    el.animate([{ translate: `0 ${PAGE_SETTLE_Y}px` }, { translate: "0 0" }], { duration: SPRING_SOFT_DURATION, easing: softSpringEasing() });
  }, [pageKey]);

  return (
    <div className={`shell${bare ? " is-bare" : ""}`}>
      {/* Painted by applyBackground (src/lib/background.ts); React never touches it after mount. */}
      <div id="backdrop" hidden />
      <GridWind paused={bare} />
      <div className="content" id="content">
        {banner && <div className="content-banner">{banner}</div>}
        <main ref={page} className="content-page">{children}</main>
      </div>
      {snowing && (
        <Suspense fallback={null}>
          <Snow still={!animations || reducedMotion} />
        </Suspense>
      )}
      {!bare && <Island />}
    </div>
  );
}
