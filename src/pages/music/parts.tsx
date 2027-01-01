// Pieces the music page and the now playing view share: cover art, cards,
// artist links, the song actions and a short confirmation toast.
import { useEffect, useState, type ReactNode } from "react";
import { formatRoute, navigate } from "../../app/router";
import { createStore } from "../../stores/createStore";
import { addToPlaylist, createPlaylist, LIKED, musicStore, removeFromPlaylist, type Playlist } from "../../stores/music";
import { queueLast, queueNext, setExpanded } from "../../stores/player";
import { Icon, type IconName } from "../../ui/Icon";
import { artistNames, artUrl, downloadTrack, type Album, type Artist, type ArtistRef, type Track } from "./api";
import type { MenuItem } from "./Menu";

// ---- art ---------------------------------------------------------------------------

export function Art({ src, size, round, fallback = "music", className }: { src: string; size?: number; round?: boolean; fallback?: IconName; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = artUrl(src);
  return (
    <span className={["music-art", round ? "is-round" : "", className ?? ""].filter(Boolean).join(" ")} style={size ? { width: size, height: size } : undefined}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <Icon name={fallback} size={size ? Math.max(16, Math.round(size * 0.36)) : 28} />
      )}
    </span>
  );
}

/** A playlist's cover: its first four songs' art as a 2×2 grid, or one cover. */
export function PlaylistArt({ playlist, size }: { playlist: Playlist; size?: number }) {
  const covers = [...new Set(playlist.tracks.map((t) => t.art).filter(Boolean))].slice(0, 4);
  if (covers.length < 4) return <Art src={covers[0] ?? ""} size={size} />;
  return (
    <span className="music-art is-mosaic" style={size ? { width: size, height: size } : undefined}>
      {covers.map((cover) => (
        <img key={cover} src={artUrl(cover)} alt="" loading="lazy" draggable={false} />
      ))}
    </span>
  );
}

/** The liked songs cover: the accent with a heart. */
export function LikedArt({ size }: { size?: number }) {
  return (
    <span className="music-art is-liked" style={size ? { width: size, height: size } : undefined}>
      <Icon name="heart" size={size ? Math.round(size * 0.4) : 48} />
    </span>
  );
}

// ---- cards -------------------------------------------------------------------------

export function Card({ href, art, title, meta }: { href: string; art: ReactNode; title: string; meta?: string }) {
  return (
    <a className="music-card squish" href={href} title={title}>
      <span className="music-card-art sl">{art}</span>
      <span className="music-card-title">{title}</span>
      {meta && <span className="music-card-meta">{meta}</span>}
    </a>
  );
}

export const albumMeta = (album: Album) => [album.type === "album" ? "" : album.type, album.year ?? "", artistNames(album.artists)].filter(Boolean).join(" · ");

export const AlbumCard = ({ album }: { album: Album }) => (
  <Card href={formatRoute({ name: "music", view: "album", id: album.id })} art={<Art src={album.art} />} title={album.title} meta={albumMeta(album)} />
);

export const ArtistCard = ({ artist }: { artist: Artist }) => (
  <a className="music-card is-artist squish" href={formatRoute({ name: "music", view: "artist", id: artist.id })} title={artist.name}>
    <span className="music-card-art sl">
      <Art src={artist.art} round fallback="music" />
    </span>
    <span className="music-card-title">{artist.name}</span>
    <span className="music-card-meta">artist</span>
  </a>
);

export const songCount = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;

// ---- artist links --------------------------------------------------------------------

/** Artist names, each a link to its page; leaves the now playing view when followed. */
export function ArtistLinks({ artists, className }: { artists: ArtistRef[]; className?: string }) {
  return (
    <span className={["music-artists", className ?? ""].filter(Boolean).join(" ")}>
      {artists.map((artist, index) => (
        <span key={`${artist.id}:${index}`}>
          {index > 0 && ", "}
          {artist.id ? (
            <a
              href={formatRoute({ name: "music", view: "artist", id: artist.id })}
              onClick={(event) => {
                event.stopPropagation();
                setExpanded(false);
              }}
            >
              {artist.name}
            </a>
          ) : (
            artist.name
          )}
        </span>
      ))}
    </span>
  );
}

// ---- toast -------------------------------------------------------------------------

const toastStore = createStore<{ message: string; at: number } | null>(null);

export function toast(message: string): void {
  toastStore.set({ message, at: Date.now() });
}

const TOAST_MS = 2200;

/** One line above the island confirming a queue or playlist change. */
export function MusicToast() {
  const value = toastStore.use((v) => v);
  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(() => toastStore.set((v) => (v === value ? null : v)), TOAST_MS);
    return () => clearTimeout(timer);
  }, [value]);
  if (!value) return null;
  return (
    <div key={value.at} className="music-toast surface-dark glass-surface" role="status">
      {value.message}
    </div>
  );
}

// ---- song actions ------------------------------------------------------------------------

/** "Add to playlist": your playlists, and a new one made from these songs. */
export function playlistItems(tracks: Track[]): MenuItem[] {
  return [
    {
      label: "new playlist",
      icon: "plus",
      onSelect: () => {
        const id = createPlaylist("", tracks);
        const name = musicStore.get().playlists.find((p) => p.id === id)?.name ?? "playlist";
        toast(`added to ${name}`);
      },
    },
    ...musicStore.get().playlists.map((playlist) => ({
      label: playlist.name,
      onSelect: () => {
        const added = addToPlaylist(playlist.id, tracks);
        toast(added ? `added to ${playlist.name}` : `already in ${playlist.name}`);
      },
    })),
  ];
}

export function queueItems(tracks: Track[]): MenuItem[] {
  return [
    { label: "play next", icon: "skip-forward", onSelect: () => (queueNext(tracks), toast("playing next")) },
    { label: "add to queue", icon: "queue", onSelect: () => (queueLast(tracks), toast("added to queue")) },
    { label: "add to playlist", icon: "plus", submenu: () => playlistItems(tracks) },
  ];
}

/** The menu on one song. `from` is the playlist it is listed in, to offer removing it. */
export function trackItems(track: Track, from?: { playlist: string; index: number }): MenuItem[] {
  const items = queueItems([track]);
  items.push({ label: "download", icon: "download", onSelect: () => (downloadTrack(track), toast("downloading")) });
  if (track.album.id) items.push({ label: "go to album", icon: "music", onSelect: () => (setExpanded(false), navigate({ name: "music", view: "album", id: track.album.id })) });
  const artist = track.artists.find((a) => a.id);
  if (artist) items.push({ label: "go to artist", icon: "arrow-right", onSelect: () => (setExpanded(false), navigate({ name: "music", view: "artist", id: artist.id })) });
  if (from) {
    items.push({
      label: from.playlist === LIKED ? "remove from liked songs" : "remove from playlist",
      icon: "trash",
      danger: true,
      onSelect: () => removeFromPlaylist(from.playlist, from.index),
    });
  }
  return items;
}
