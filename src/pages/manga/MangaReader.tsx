// The reader (#/manga/:source/:id/:chapter), ported from showReader in
// assets/js/b.manga.js: a sticky bar with Back, the chapter and prev/next,
// then the chapter's pages stacked in one column. Arrow Left/Right step
// between chapters.
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/router";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import {
  chapterLabel,
  createSession,
  neighbours,
  pages as fetchPages,
  imageUrl,
  PAGE_RETRIES,
  retryDelay,
  retrySrc,
  type Source,
} from "./api";
import { messageOf, useSeries, type Load } from "./useSeries";
import "./manga.css";

// Arrow keys belong to whatever has focus when that is a field or another
// part of the app (the island, an overlay); the reader only takes them from
// the page itself.
function ownsKey(event: KeyboardEvent, reader: HTMLElement | null): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.matches("input, textarea, select, [contenteditable]")) return false;
  if (document.getElementById("root")?.hasAttribute("inert")) return false;
  return target === document.body || Boolean(reader?.contains(target));
}

export function MangaReader({ source, id, chapter }: { source: Source; id: string; chapter: string }) {
  const [series] = useSeries(source, id);
  const [state, setState] = useState<Load<string[]>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [session] = useState(createSession);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => () => session.invalidate(), [session]);

  useEffect(() => {
    document.getElementById("content")?.scrollTo(0, 0);
  }, [chapter]);

  // The pages do not wait for the chapter list: a deep link still reads even
  // when only the list fails.
  useEffect(() => {
    const mine = session.next();
    setState({ kind: "loading" });
    fetchPages(source, chapter).then(
      (data) => session.isCurrent(mine) && setState({ kind: "ready", data }),
      (error: unknown) => session.isCurrent(mine) && setState({ kind: "error", message: messageOf(error) }),
    );
  }, [source, chapter, attempt, session]);

  const data = series.kind === "ready" ? series.data : null;
  const { index, prev, next } = data ? neighbours(data.chapters, chapter) : { index: -1, prev: undefined, next: undefined };
  const current = data && index >= 0 ? data.chapters[index] : undefined;
  const label = data ? [data.info.title, current && chapterLabel(current)].filter(Boolean).join(" · ") : series.kind === "loading" ? "loading..." : "";

  const go = (target: { id: string } | undefined) => target && navigate({ name: "manga", source, id, chapter: target.id });

  // The key listener is added once and reads the current neighbours from here.
  const latest = useRef({ prev, next, go });
  useEffect(() => {
    latest.current = { prev, next, go };
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (!ownsKey(event, root.current)) return;
      const target = event.key === "ArrowLeft" ? latest.current.prev : latest.current.next;
      if (!target) return;
      event.preventDefault();
      latest.current.go(target);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="manga" ref={root}>
      <section className="manga-view manga-reader">
        <header className="manga-reader-bar">
          <IconButton className="manga-back" icon="arrow-left" label="Back to chapters" onClick={() => navigate({ name: "manga", source, id })} />
          <span className="manga-reader-label" title={data ? label : undefined}>
            {label}
          </span>
          <IconButton className="manga-nav-btn" icon="arrow-left" label="Previous chapter" disabled={!prev} onClick={() => go(prev)} />
          <IconButton className="manga-nav-btn" icon="arrow-right" label="Next chapter" disabled={!next} onClick={() => go(next)} />
        </header>

        {state.kind === "loading" && (
          <p className="manga-status" role="status">
            loading pages...
          </p>
        )}
        {state.kind === "error" && (
          <div className="manga-foot" role="alert">
            <p className="manga-status is-error">{state.message}</p>
            <Button className="manga-more" onClick={() => setAttempt((n) => n + 1)}>
              retry
            </Button>
          </div>
        )}
        {state.kind === "ready" && state.data.length === 0 && <p className="manga-status">this chapter has no pages</p>}
        {state.kind === "ready" && state.data.length > 0 && (
          <>
            <div className="manga-pages">
              {state.data.map((src, number) => (
                <Page key={src} src={imageUrl(src)} number={number + 1} />
              ))}
            </div>
            {next && (
              <Button className="manga-more" onClick={() => go(next)}>
                next chapter
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

// One page: lazy, retried a few times with a growing delay (image requests
// sometimes drop), then shown as failed with its own retry.
function Page({ src, number }: { src: string; number: number }) {
  const [tries, setTries] = useState(0);
  const [phase, setPhase] = useState<"loading" | "loaded" | "failed">("loading");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const onError = () => {
    if (tries >= PAGE_RETRIES) return setPhase("failed");
    timer.current = setTimeout(() => setTries((n) => n + 1), retryDelay(tries + 1));
  };

  const again = () => {
    setPhase("loading");
    // A fresh marker past the automatic ones, so the browser asks again.
    setTries((n) => n + 1);
  };

  if (phase === "failed") {
    return (
      <div className="manga-page is-failed" role="alert">
        <p className="manga-status is-error">page {number} did not load</p>
        <Button className="manga-more" onClick={again}>
          retry
        </Button>
      </div>
    );
  }

  return (
    <img
      className={`manga-page${phase === "loading" ? " is-loading" : ""}`}
      src={retrySrc(src, tries)}
      alt={`page ${number}`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={() => setPhase("loaded")}
      onError={onError}
    />
  );
}
