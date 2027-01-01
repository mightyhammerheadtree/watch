import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  gameLabel,
  gameLauncherFileName,
  gameLauncherHtml,
  gameStandaloneHtml,
  type Game,
} from "../lib/games";
import { handlePanicKey } from "../app/useDocumentBehaviours";
import { breezeApi, config } from "../lib/globals";
import { ensureEngine } from "../pages/browser/engine";
import { MiniPlayer } from "../pages/music/MiniPlayer";
import { recordRecent, toggleFavoriteGame, useFavorites } from "../stores/library";
import { closeGame, useUi } from "../stores/ui";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { usePresence } from "../ui/motion";
import "./game-player.css";

// Key presses inside the game's frame never reach this document, so the panic
// key would be dead while you play. Proxied games get the browser's KeyRelay;
// a direct game is listened to here, on every load of its document. Only a
// same-origin frame can be reached; a cross-origin one throws and is left be.
// (The legacy direct player had no relay at all.)
function relayPanicKey(frame: HTMLIFrameElement): void {
  try {
    frame.contentWindow?.addEventListener("keydown", (event) => handlePanicKey(event), true);
  } catch {
    // cross-origin
  }
}

// Same attributes as the direct game player in legacy.html.
const FRAME_ALLOW = "autoplay; fullscreen; gamepad";
const FRAME_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-orientation-lock allow-presentation allow-modals allow-downloads";

export type LaunchPlan = { kind: "direct"; src: string } | { kind: "proxy"; url: string };

// How a game is put on screen. Webports come from another origin, so they
// always go through the proxy. So do local games when the page is not served
// by the backend (the SVG/CDN build): /games/ then lives on a different host
// than the page.
export function gameLaunchPlan(
  game: Pick<Game, "path" | "webportUrl">,
  cfg: { api?: string },
  api: (path: string) => string = breezeApi,
): LaunchPlan {
  const url = game.webportUrl || api("/games/" + game.path);
  if (game.webportUrl || cfg.api) return { kind: "proxy", url };
  return { kind: "direct", src: url };
}

// Saves an .html that opens the game on its own: the game's page, with its
// files still loaded from here. It will be opened from disk, hence the
// absolute url. A page that cannot be read is framed instead.
export async function buildGameDownload(name: string, url: string): Promise<{ html: string; fileName: string }> {
  let html: string;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    html = gameStandaloneHtml(await response.text(), url);
  } catch {
    html = gameLauncherHtml(name, url);
  }
  return { html, fileName: gameLauncherFileName(name) };
}

function saveHtml(html: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function GamePlayer() {
  const game = useUi((state) => state.gamePlayer);
  // The player stays up for its exit, still showing the game it closed.
  const { mounted, closing } = usePresence(Boolean(game));
  const [last, setLast] = useState(game);
  if (game && game !== last) setLast(game);
  const shown = game ?? last;
  if (!mounted || !shown) return null;
  // Keyed by id so every game gets a fresh frame (and a fresh history).
  return <Player key={shown.id} game={shown} closing={closing} />;
}

function Player({ game, closing = false }: { game: Game; closing?: boolean }) {
  const favourites = useFavorites();
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<HTMLElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [saving, setSaving] = useState(false);
  const name = gameLabel(game);
  const favourite = favourites.includes(game.id);
  // Decided once per game: the config does not change while it is playing.
  const [plan] = useState(() => gameLaunchPlan(game, config()));

  useEffect(() => {
    recordRecent({ kind: "game", id: game.id, title: name, ...(game.img ? { image: game.img } : {}) });
  }, [game.id]);

  // The page behind is out of reach while a game is up: no focus, no clicks,
  // hidden from assistive tech. Focus lands on Close (so Escape works until the
  // player clicks into the game) and returns to whatever opened the game.
  useEffect(() => {
    const page = document.getElementById("root");
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    page?.setAttribute("inert", "");
    player.current?.querySelector<HTMLElement>("[data-game-close]")?.focus();
    return () => {
      page?.removeAttribute("inert");
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const leaving = useRef(closing);
  leaving.current = closing;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || leaving.current) return;
      // In fullscreen the first Escape belongs to the browser.
      if (document.fullscreenElement) return;
      closeGame();
    };
    const onFullscreen = () => setFullscreen(document.fullscreenElement === frame.current);
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void frame.current?.requestFullscreen?.().catch(() => {});
  };

  const download = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const url = plan.kind === "direct" ? plan.src : plan.url;
      const { html, fileName } = await buildGameDownload(name, new URL(url, location.href).href);
      saveHtml(html, fileName);
    } finally {
      setSaving(false);
    }
  };

  const root = document.getElementById("overlay-root") ?? document.body;
  return createPortal(
    <section
      ref={player}
      className={`game-player surface-dark${closing ? " is-closing" : ""}`}
      inert={closing}
      role="dialog"
      aria-modal="true"
      aria-label={name}
    >
      <header className="game-bar">
        <h2 className="game-bar-title">{name}</h2>
        <MiniPlayer className="game-bar-music" />
        <IconButton
          icon="heart"
          label={`Favourite ${name}`}
          aria-pressed={favourite}
          className="game-bar-heart"
          onClick={() => toggleFavoriteGame(game.id)}
        />
        <IconButton icon="download" label="Download as HTML" disabled={saving} onClick={download} />
        <IconButton
          icon={fullscreen ? "minimize" : "maximize"}
          label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          onClick={toggleFullscreen}
        />
        <IconButton icon="x" label="Close game" data-game-close="" onClick={closeGame} />
      </header>
      {plan.kind === "direct" ? (
        <iframe
          ref={frame}
          className="game-frame"
          title={name}
          src={plan.src}
          allow={FRAME_ALLOW}
          sandbox={FRAME_SANDBOX}
          onLoad={(event) => relayPanicKey(event.currentTarget)}
        />
      ) : (
        <ProxiedGame url={plan.url} title={name} frameRef={frame} />
      )}
    </section>,
    root,
  );
}

type ProxyState = { kind: "loading" } | { kind: "ready" } | { kind: "error"; message: string };

// A game that has to go through the proxy (webports, or local games on a
// remote backend). Scramjet keeps its history on the iframe it was created
// for, so every launch and every retry gets a fresh iframe with the same
// attributes as the direct player.
function ProxiedGame({ url, title, frameRef }: { url: string; title: string; frameRef: RefObject<HTMLIFrameElement | null> }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ProxyState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let iframe: HTMLIFrameElement | null = null;
    setState({ kind: "loading" });

    ensureEngine({ extensions: false })
      .then((engine) => {
        if (cancelled || !host.current) return;
        iframe = document.createElement("iframe");
        iframe.className = "game-frame";
        iframe.title = title;
        iframe.setAttribute("allow", FRAME_ALLOW);
        iframe.setAttribute("sandbox", FRAME_SANDBOX);
        iframe.allowFullscreen = true;
        host.current.replaceChildren(iframe);
        // The fullscreen button targets whatever frame is live.
        frameRef.current = iframe;
        engine.proxyFrame(iframe, url);
        setState({ kind: "ready" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error("[games] proxy failed:", error);
        setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      });

    return () => {
      cancelled = true;
      if (frameRef.current === iframe) frameRef.current = null;
      iframe?.remove();
    };
  }, [url, attempt]);

  return (
    <div className="game-proxy">
      <div ref={host} className="game-proxy-host" />
      {state.kind === "loading" && (
        <div className="game-pending" role="status">
          <p>starting the proxy…</p>
        </div>
      )}
      {state.kind === "error" && (
        <div className="game-pending" role="alert">
          <p>could not start the proxy: {state.message}</p>
          <Button variant="primary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            retry
          </Button>
        </div>
      )}
    </div>
  );
}
