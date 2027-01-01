// The small music player: the cover ringed by the song's progress, the title,
// play/pause and next. It sits in the island, the browser toolbar and the game
// player's bar while anything is queued; the cover opens the now playing view.
// Settings → General turns it off everywhere.
import type { CSSProperties, ReactNode } from "react";
import { currentTrack, next, setExpanded, togglePlay, usePlayer, usePosition } from "../../stores/player";
import { useSettings } from "../../stores/settings";
import { Icon } from "../../ui/Icon";
import { artistNames, artUrl } from "./api";
import "./mini-player.css";

type MiniPlayerProps = {
  /** Shown before the player when it shows (a divider from what it follows). */
  lead?: ReactNode;
  className?: string;
  /**
   * Extra attributes per control (`open`, `play`, `next`), for the host's own
   * keyboard handling (the island's arrow keys find items by data attribute).
   */
  controlProps?: (control: "open" | "play" | "next") => Record<`data-${string}`, string>;
};

export function MiniPlayer({ lead, className, controlProps = () => ({}) }: MiniPlayerProps) {
  const enabled = useSettings().musicIsland;
  const track = usePlayer(currentTrack);
  const playing = usePlayer((state) => state.playing);
  if (!enabled || !track) return null;
  const art = artUrl(track.art);
  return (
    <>
      {lead}
      <div className={["mini-np", className ?? ""].filter(Boolean).join(" ")}>
        <button type="button" className="mini-np-open" aria-label={`now playing: ${track.title}`} onClick={() => setExpanded(true)} {...controlProps("open")}>
          <ProgressRing>{art ? <img src={art} alt="" draggable={false} /> : <Icon name="music" size={14} />}</ProgressRing>
          <span className="mini-np-text">
            <span className="mini-np-title">{track.title}</span>
            <span className="mini-np-artist">{artistNames(track.artists)}</span>
          </span>
        </button>
        <button
          type="button"
          className="mini-np-btn"
          aria-label={playing ? "pause" : "play"}
          title={playing ? "pause" : "play"}
          onClick={togglePlay}
          {...controlProps("play")}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <button type="button" className="mini-np-btn mini-np-next" aria-label="next" title="next" onClick={next} {...controlProps("next")}>
          <Icon name="skip-forward" />
        </button>
      </div>
    </>
  );
}

// Its own component, so only the ring re-renders as the song plays.
function ProgressRing({ children }: { children: ReactNode }) {
  const position = usePosition();
  const duration = usePlayer((state) => state.duration);
  const fraction = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <span className="mini-np-art" style={{ "--np-progress": fraction } as CSSProperties}>
      {children}
    </span>
  );
}
