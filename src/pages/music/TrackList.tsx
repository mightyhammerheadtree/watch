// A list of songs. Pressing a row plays the whole list from that song, so the
// rest of the album, playlist or results follow in the queue.
import { useMemo } from "react";
import { currentTrack, playTracks, togglePlay, usePlayer } from "../../stores/player";
import { toggleLike, useMusicLibrary } from "../../stores/music";
import { Icon } from "../../ui/Icon";
import { formatTime, type Track } from "./api";
import { MenuButton } from "./Menu";
import { Art, ArtistLinks, trackItems } from "./parts";

type TrackListProps = {
  tracks: Track[];
  /** Numbers instead of covers (an album, where every cover is the same). */
  numbered?: boolean;
  /** Show the album column (search results, playlists). */
  showAlbum?: boolean;
  /** The playlist these rows come from, which adds "remove" to each row's menu. */
  playlist?: string;
};

export function TrackList({ tracks, numbered, showAlbum: wantAlbum, playlist }: TrackListProps) {
  const playingId = usePlayer((state) => currentTrack(state)?.id);
  const playing = usePlayer((state) => state.playing);
  const liked = useMusicLibrary((library) => library.liked);
  const likedIds = useMemo(() => new Set(liked.map((t) => t.id)), [liked]);
  // Search results do not carry album titles; no empty column for them.
  const showAlbum = wantAlbum && tracks.some((track) => track.album.title);
  return (
    <ol className={["music-tracks", showAlbum ? "has-album" : ""].filter(Boolean).join(" ")}>
      {tracks.map((track, index) => {
        const isCurrent = track.id === playingId;
        const isLiked = likedIds.has(track.id);
        return (
          <li
            key={`${track.id}:${index}`}
            className={["music-track", "sl-press", isCurrent ? "is-current" : ""].filter(Boolean).join(" ")}
            onClick={() => (isCurrent ? togglePlay() : playTracks(tracks, index))}
          >
            <span className="music-track-lead">
              {numbered ? (
                <span className="music-track-num num">{isCurrent ? <Icon name={playing ? "volume-high" : "pause"} size={16} /> : index + 1}</span>
              ) : (
                <span className="music-track-cover">
                  <Art src={track.art} size={40} />
                  {isCurrent && (
                    <span className="music-track-now">
                      <Icon name={playing ? "volume-high" : "pause"} size={16} />
                    </span>
                  )}
                </span>
              )}
            </span>
            <span className="music-track-text">
              <button
                type="button"
                className="music-track-title"
                aria-label={`play ${track.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  if (isCurrent) togglePlay();
                  else playTracks(tracks, index);
                }}
              >
                {track.title}
                {track.explicit && <span className="music-explicit" aria-label="explicit">e</span>}
              </button>
              <ArtistLinks artists={track.artists} className="music-track-artists" />
            </span>
            {showAlbum && (
              <span className="music-track-album">
                {track.album.id && track.album.title ? (
                  <a href={`#/music/album/${encodeURIComponent(track.album.id)}`} onClick={(event) => event.stopPropagation()}>
                    {track.album.title}
                  </a>
                ) : (
                  track.album.title
                )}
              </span>
            )}
            <button
              type="button"
              className={["music-heart", isLiked ? "is-liked" : ""].filter(Boolean).join(" ")}
              aria-pressed={isLiked}
              aria-label={isLiked ? "remove from liked songs" : "add to liked songs"}
              title={isLiked ? "remove from liked songs" : "add to liked songs"}
              onClick={(event) => {
                event.stopPropagation();
                toggleLike(track);
              }}
            >
              <Icon name="heart" size={16} />
            </button>
            <span className="music-track-time num">{track.duration ? formatTime(track.duration) : ""}</span>
            <MenuButton label={`more for ${track.title}`} items={() => trackItems(track, playlist ? { playlist, index } : undefined)} />
          </li>
        );
      })}
    </ol>
  );
}
