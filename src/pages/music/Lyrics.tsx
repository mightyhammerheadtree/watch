// Synced lyrics for the song playing, drawn by <am-lyrics>
// (github.com/binimum/am-lyrics). The server finds the lyrics (word-synced from
// lrc.red, or line-synced from LRCLIB) and the element is handed the TTML, so it
// never fetches anything itself. Pressing a line seeks there.
import { useEffect, useRef, useState } from "react";
import { audio, seek, togglePlay } from "../../stores/player";
import { motionOff } from "../../ui/motion";
import { lyrics as fetchLyrics, type Track } from "./api";

type AmLyricsElement = HTMLElement & {
  ttml?: string;
  songTitle?: string;
  songArtist?: string;
  songAlbum?: string;
  highlightColor: string;
  fontFamily?: string;
  autoScroll: boolean;
  interpolate: boolean;
  paused: boolean;
  noAutoAlternates: boolean;
  reducedMotion: boolean;
  currentTime: number;
};

// The element's own header holds translation (a direct Google request) and
// download controls; neither belongs here.
const HIDE_HEADER = ".lyrics-header { display: none !important; }";

type State = { kind: "loading" } | { kind: "synced" } | { kind: "plain"; text: string } | { kind: "none" } | { kind: "error" };

export function Lyrics({ track }: { track: Track }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let el: AmLyricsElement | null = null;
    let frame = 0;
    setState({ kind: "loading" });

    Promise.all([fetchLyrics(track, controller.signal), import("@uimaxbai/am-lyrics/am-lyrics.js")]).then(
      ([found]) => {
        if (controller.signal.aborted) return;
        if (!found.ttml) {
          setState(found.plain ? { kind: "plain", text: found.plain } : { kind: "none" });
          return;
        }
        el = document.createElement("am-lyrics") as AmLyricsElement;
        Object.assign(el, {
          songTitle: track.title,
          songArtist: track.artists[0]?.name ?? "",
          songAlbum: track.album.title,
          songDurationMs: track.duration,
          highlightColor: "#ffffff",
          // The element sets its own face unless given one: the app's font.
          fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font").trim() || undefined,
          autoScroll: true,
          interpolate: true,
          noAutoAlternates: true,
          reducedMotion: motionOff(),
          ttml: found.ttml,
        });
        el.addEventListener("line-click", (event) => {
          const at = (event as CustomEvent<{ timestamp?: number }>).detail?.timestamp;
          if (typeof at !== "number") return;
          seek(at);
          if (audio().paused) togglePlay();
        });
        host.current?.append(el);
        const root = el.shadowRoot;
        if (root && "adoptedStyleSheets" in root) {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(HIDE_HEADER);
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        }
        setState({ kind: "synced" });
        // The element interpolates between samples; a frame-rate feed keeps
        // word timing exact through seeks and pauses.
        const tick = () => {
          const player = audio();
          if (el) {
            el.paused = player.paused;
            el.currentTime = player.currentTime * 1000;
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      () => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      },
    );

    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      el?.remove();
    };
  }, [track]);

  return (
    <div className="np-lyrics">
      <div ref={host} className="np-lyrics-host" hidden={state.kind !== "synced"} />
      {state.kind === "loading" && <p className="np-note">finding lyrics...</p>}
      {state.kind === "none" && <p className="np-note">no lyrics for this song</p>}
      {state.kind === "error" && <p className="np-note">lyrics are not available right now</p>}
      {state.kind === "plain" && <p className="np-plain">{state.text}</p>}
    </div>
  );
}
