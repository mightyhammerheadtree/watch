// The row under the home shortcuts: a clock, the newest recent item and the
// newest What's new entry, each a radius-22 card in the legacy language.
import { useEffect, useState } from "react";
import { navigate, type Route } from "../../app/router";
import type { RecentItem } from "../../lib/library";
import { clockDate, clockTime, playedAgo } from "../../lib/home";
import { useNewestEntry } from "../../stores/announcements";
import { useRecents } from "../../stores/library";
import { openGame, setWhatsNew } from "../../stores/ui";
import { useGamesCatalog } from "../games/useGames";

// Ticks on each minute boundary, so the clock turns over with the system clock.
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setNow(Date.now());
        schedule();
      }, 60_000 - (Date.now() % 60_000) + 50);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

// Manga recents are saved as "<source>:<id>" (dex or pill), which is what the
// manga route needs; anything else opens the manga page.
function recentRoute(item: RecentItem): Route {
  if (item.kind === "movie" || item.kind === "tv") return { name: "movies", type: item.kind, id: item.id };
  const [, source, id] = /^(dex|pill):(.+)$/.exec(item.id) ?? [];
  return source && id ? { name: "manga", source: source as "dex" | "pill", id } : { name: "manga" };
}

function JumpBackIn({ item, now }: { item: RecentItem; now: number }) {
  const isGame = item.kind === "game";
  const webport = item.id.startsWith("wp:");
  // The island already loads the library; webports only when the recent is one.
  const library = useGamesCatalog("games", isGame && !webport);
  const webports = useGamesCatalog("webports", isGame && webport);
  const game = isGame ? (webport ? webports : library).games.find((entry) => entry.id === item.id) : undefined;
  const [broken, setBroken] = useState(false);

  const reopen = () => {
    if (!isGame) return navigate(recentRoute(item));
    if (game) openGame(game);
  };

  return (
    <button type="button" className="widget widget-recent glass-surface sl squish" data-widget="recent" onClick={reopen}>
      <span className="widget-label">jump back in</span>
      <span className="widget-row">
        {/* No referrer: MangaDex swaps hotlinked covers for a placeholder, as on the manga page. */}
        {item.image && !broken ? (
          <img src={item.image} alt="" width={44} height={44} loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setBroken(true)} />
        ) : (
          <span className="widget-cover-empty" aria-hidden="true" />
        )}
        <span className="widget-text">
          <span className="widget-title">{item.title}</span>
          <span className="widget-meta">{playedAgo(item.kind, item.at, now)}</span>
        </span>
      </span>
    </button>
  );
}

const FALLBACK_VERSION = "1.1.0";

export function Widgets() {
  const now = useMinute();
  const recent = useRecents()[0];
  const entry = useNewestEntry();
  const date = new Date(now);
  const release = entry
    ? [entry.version, entry.title.toLowerCase()].filter(Boolean).join(" · ")
    : FALLBACK_VERSION;

  return (
    <section className="home-widgets" aria-label="At a glance">
      <div className="widget widget-clock glass-surface" data-widget="clock">
        <span className="widget-label">{clockDate(date)}</span>
        <time className="widget-time num" dateTime={date.toISOString()}>{clockTime(date)}</time>
      </div>
      {recent && <JumpBackIn item={recent} now={now} />}
      <button type="button" className="widget widget-news glass-surface sl squish" data-widget="whatsnew" onClick={() => setWhatsNew(true)}>
        <span className="widget-label">what’s new</span>
        <span className="widget-pill">{release}</span>
      </button>
    </section>
  );
}
