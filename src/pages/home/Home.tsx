import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { navigate } from "../../app/router";
import { pickSplashText } from "../../lib/home";
import { openGame } from "../../stores/ui";
import { useSettings } from "../../stores/settings";
import { Icon } from "../../ui/Icon";
import { SantaHat } from "../../ui/SantaHat";
import { Keycap } from "../../ui/Keycap";
import { openInBrowser } from "../browser/store";
import type { SearchRow } from "./search";
import { SearchResults, type SearchResultsHandle } from "./SearchResults";
import { Widgets } from "./Widgets";
import "./home.css";

// The four quick links. Each is a real link (so it reads as one and middle
// click or copy still work) that hands its URL to the browser instead.
const SHORTCUTS = [
  { label: "GeForce", url: "https://play.geforcenow.com/", host: "play.geforcenow.com" },
  { label: "YouTube", url: "https://www.youtube.com/", host: "youtube.com" },
  { label: "TikTok", url: "https://www.tiktok.com/", host: "tiktok.com" },
  { label: "Discord", url: "https://discord.com/app", host: "discord.com" },
] as const;

type HomeProps = {
  // Inside an internal browser tab the tab navigates itself. On the main page
  // this is left out and the input opens in the browser.
  onNavigate?: (input: string) => void;
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.matches("input, textarea, select, [contenteditable]");
}

export function Home({ onNavigate }: HomeProps) {
  const [query, setQuery] = useState("");
  // One placeholder per mount, so typing and re-renders don't reshuffle it.
  const [placeholder] = useState(() => pickSplashText());
  const { christmasMode } = useSettings();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const results = useRef<SearchResultsHandle>(null);
  // Escape (or a press elsewhere on the page) puts the results away until
  // the next keystroke.
  const [dismissed, setDismissed] = useState(false);
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const searching = Boolean(query.trim()) && !dismissed;

  const go = (input: string) => (onNavigate ?? openInBrowser)(input);

  const pick = useCallback(
    (row: SearchRow) => {
      setQuery("");
      inputRef.current?.blur();
      if (row.kind === "game") openGame(row.game);
      else if (row.kind === "manga") navigate({ name: "manga", source: row.source, id: row.id });
      else if (row.kind === "show") navigate({ name: "movies", type: row.type, id: row.id });
      else (onNavigate ?? openInBrowser)(row.input);
    },
    [onNavigate],
  );

  useEffect(() => {
    if (!searching) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (formRef.current?.contains(target) || rootRef.current?.querySelector(".home-results")?.contains(target)) return;
      setDismissed(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [searching]);

  // "/" jumps to the search, but never steals the key from a field or a
  // shortcut chord, and stays out of the way of a hidden copy (a background tab).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target) || rootRef.current?.closest("[hidden]")) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = query.trim();
    if (!value) return;
    // Enter takes the highlighted result: the top game, else the web.
    if (searching && results.current?.pick()) return;
    setQuery("");
    go(value);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && searching) {
      event.preventDefault();
      setDismissed(true);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && searching) {
      event.preventDefault();
      results.current?.move(event.key === "ArrowDown" ? 1 : -1);
    }
  };

  return (
    <div className="home" ref={rootRef}>
      <h1 className="home-title">
        <span className="home-title-word">
          breeze
          {christmasMode && <SantaHat className="home-title-hat" />}
        </span>
      </h1>

      <form ref={formRef} className="home-search glass-surface" role="search" onSubmit={onSubmit}>
        <Icon name="search" className="home-search-icon" />
        <input
          ref={inputRef}
          className="home-search-input"
          type="search"
          name="q"
          aria-label="Search games, manga, shows and the web"
          role="combobox"
          aria-expanded={searching}
          aria-controls={searching ? "home-results" : undefined}
          aria-autocomplete="list"
          aria-activedescendant={searching ? activeId : undefined}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setDismissed(false);
          }}
          onKeyDown={onKeyDown}
        />
        {/* Enter submits; the "/" shortcut still jumps here. */}
        <Keycap aria-hidden>Enter</Keycap>
      </form>

      {searching && <SearchResults ref={results} query={query} onPick={pick} onActiveChange={setActiveId} />}

      {/* Shortcuts and widgets step aside while results show. */}
      {!searching && (
        <>
          <nav className="home-shortcuts" aria-label="Quick links">
            {SHORTCUTS.map(({ label, url, host }) => (
              <a
                key={label}
                className="home-shortcut glass-surface sl squish"
                href={url}
                onClick={(event) => {
                  event.preventDefault();
                  go(url);
                }}
              >
                <img className="home-shortcut-icon" src={`https://icons.duckduckgo.com/ip3/${host}.ico`} alt="" width={22} height={22} loading="lazy" />
                <span className="home-shortcut-label">{label}</span>
              </a>
            ))}
          </nav>
          <Widgets />
        </>
      )}
    </div>
  );
}
