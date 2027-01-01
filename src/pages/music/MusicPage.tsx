// The music page: search and your library on #/music, and one page each for
// an album, an artist or a playlist (liked songs is the playlist "liked").
// Songs play through the app-wide player (src/stores/player.ts); the island
// and the now playing view control it from anywhere.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { formatRoute, navigate, type MusicView } from "../../app/router";
import {
  createPlaylist, deletePlaylist, LIKED, PLAYLIST_NAME_MAX, renamePlaylist, useMusicLibrary, type Playlist,
} from "../../stores/music";
import { currentTrack, playTracks, setExpanded, usePlayer } from "../../stores/player";
import { useSettings } from "../../stores/settings";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icon";
import { TextField } from "../../ui/TextField";
import * as music from "./api";
import type { AlbumPage, ArtistPage, SearchResults, Track } from "./api";
import { MenuButton, type MenuItem } from "./Menu";
import { AlbumCard, Art, ArtistCard, ArtistLinks, Card, LikedArt, PlaylistArt, queueItems, songCount } from "./parts";
import { SpotifyImportDialog } from "./SpotifyImport";
import { TrackList } from "./TrackList";
import "./music.css";

// The search survives a trip into an album and back.
let lastQuery = "";
const SEARCH_DELAY = 300;
const RECENT_SHOWN = 8;

type Load<T> = { kind: "loading" } | { kind: "ready"; data: T } | { kind: "error"; message: string };

/** Fetches once per key; a newer key aborts the older request. */
function useLoad<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: "loading" });
    fetcher(controller.signal).then(
      (data) => setState({ kind: "ready", data }),
      (error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => controller.abort();
    // fetcher closes over `key`, which is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  return [state, () => setAttempt((n) => n + 1)];
}

const totalTime = (tracks: Track[]) => {
  const minutes = Math.round(tracks.reduce((sum, t) => sum + t.duration, 0) / 60000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`;
};

export function MusicPage({ view, id }: { view?: MusicView; id?: string }) {
  return (
    <div className="music">
      <section className="music-view">
        {view === "album" && id ? (
          <AlbumView key={id} id={id} />
        ) : view === "artist" && id ? (
          <ArtistView key={id} id={id} />
        ) : view === "playlist" && id ? (
          <PlaylistView key={id} id={id} />
        ) : (
          <MusicHome />
        )}
      </section>
    </div>
  );
}

// ---- home: search and library ---------------------------------------------------------

function MusicHome() {
  const [input, setInput] = useState(lastQuery);
  const [query, setQuery] = useState(lastQuery);
  const [naming, setNaming] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const value = input.trim();
    if (value === query) return;
    const timer = setTimeout(() => setQuery(value), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [input, query]);

  useEffect(() => {
    lastQuery = query;
  }, [query]);

  return (
    <>
      <header className="music-head">
        <h1 className="music-title">music</h1>
        <span className="music-count">{query ? "results" : "your library"}</span>
        <NowPlayingChip />
        <form className="music-search" role="search" onSubmit={(event) => event.preventDefault()}>
          <TextField
            icon="search"
            type="search"
            placeholder="search songs, albums and artists"
            aria-label="Search songs, albums and artists"
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
        </form>
      </header>
      {query ? <Results key={query} query={query} /> : <Library onNew={() => setNaming(true)} onImport={() => setImporting(true)} />}
      <SpotifyImportDialog open={importing} onClose={() => setImporting(false)} />
      <NameDialog
        open={naming}
        title="new playlist"
        action="create"
        onClose={() => setNaming(false)}
        onSubmit={(name) => {
          const id = createPlaylist(name);
          setNaming(false);
          navigate({ name: "music", view: "playlist", id });
        }}
      />
    </>
  );
}

/**
 * When the island's player is turned off, the page still shows what is
 * playing, as a way back into the now playing view.
 */
function NowPlayingChip() {
  const track = usePlayer(currentTrack);
  const islandPlayer = useSettings().musicIsland;
  if (!track || islandPlayer) return null;
  return (
    <button type="button" className="music-chip sl squish" onClick={() => setExpanded(true)}>
      <Art src={track.art} size={28} />
      <span className="music-chip-text">{track.title}</span>
    </button>
  );
}

function Results({ query }: { query: string }) {
  const [state, retry] = useLoad<SearchResults>(query, (signal) => music.search(query, signal));
  if (state.kind === "loading") return <p className="music-status">searching...</p>;
  if (state.kind === "error") return <ErrorLine message={state.message} retry={retry} />;
  const { tracks, albums, artists } = state.data;
  if (!tracks.length && !albums.length && !artists.length) return <p className="music-status">nothing found</p>;
  return (
    <>
      {tracks.length > 0 && (
        <Section title="songs">
          <TrackList tracks={tracks} showAlbum />
        </Section>
      )}
      {albums.length > 0 && (
        <Section title="albums">
          <div className="music-grid">
            {albums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </Section>
      )}
      {artists.length > 0 && (
        <Section title="artists">
          <div className="music-grid">
            {artists.map((artist) => (
              <ArtistCard key={artist.id} artist={artist} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function Library({ onNew, onImport }: { onNew: () => void; onImport: () => void }) {
  const liked = useMusicLibrary((library) => library.liked);
  const playlists = useMusicLibrary((library) => library.playlists);
  const recent = useMusicLibrary((library) => library.recent);
  return (
    <>
      <Section title="playlists">
        <div className="music-grid">
          <Card href={formatRoute({ name: "music", view: "playlist", id: LIKED })} art={<LikedArt />} title="liked songs" meta={songCount(liked.length)} />
          {playlists.map((playlist) => (
            <Card
              key={playlist.id}
              href={formatRoute({ name: "music", view: "playlist", id: playlist.id })}
              art={<PlaylistArt playlist={playlist} />}
              title={playlist.name}
              meta={songCount(playlist.tracks.length)}
            />
          ))}
          <button type="button" className="music-card is-new squish" onClick={onNew}>
            <span className="music-card-art sl">
              <Art src="" fallback="plus" />
            </span>
            <span className="music-card-title">new playlist</span>
          </button>
          <button type="button" className="music-card is-new squish" onClick={onImport}>
            <span className="music-card-art sl">
              <Art src="" fallback="download" />
            </span>
            <span className="music-card-title">import from spotify</span>
          </button>
        </div>
      </Section>
      <Section title="recently played">
        {recent.length ? (
          <TrackList tracks={recent.slice(0, RECENT_SHOWN)} showAlbum />
        ) : (
          <p className="music-status">search for a song, album or artist to start listening</p>
        )}
      </Section>
    </>
  );
}

// ---- album ------------------------------------------------------------------------

function AlbumView({ id }: { id: string }) {
  const [state, retry] = useLoad<AlbumPage>(id, (signal) => music.album(id, signal));
  if (state.kind === "loading") return <DetailSkeleton />;
  if (state.kind === "error") return <ErrorLine message={state.message} retry={retry} />;
  const { album, tracks } = state.data;
  return (
    <>
      <DetailHead
        art={<Art src={album.art} size={200} />}
        kind={[album.type, album.year].filter(Boolean).join(" · ")}
        title={album.title}
        byline={<ArtistLinks artists={album.artists} />}
        meta={tracks.length ? `${songCount(tracks.length)} · ${totalTime(tracks)}` : ""}
        tracks={tracks}
        more={() => queueItems(tracks)}
      />
      {tracks.length ? <TrackList tracks={tracks} numbered /> : <p className="music-status">nothing on this release can be played</p>}
    </>
  );
}

// ---- artist -----------------------------------------------------------------------

function ArtistView({ id }: { id: string }) {
  const [state, retry] = useLoad<ArtistPage>(id, (signal) => music.artist(id, signal));
  if (state.kind === "loading") return <DetailSkeleton round />;
  if (state.kind === "error") return <ErrorLine message={state.message} retry={retry} />;
  const { artist, top, albums, singles } = state.data;
  return (
    <>
      <DetailHead art={<Art src={artist.art} size={200} round />} kind="artist" title={artist.name} tracks={top} more={() => queueItems(top)} />
      {top.length > 0 && (
        <Section title="top songs">
          <TrackList tracks={top} showAlbum />
        </Section>
      )}
      {albums.length > 0 && (
        <Section title="albums">
          <div className="music-grid">
            {albums.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </Section>
      )}
      {singles.length > 0 && (
        <Section title="singles and eps">
          <div className="music-grid">
            {singles.map((album) => (
              <AlbumCard key={album.id} album={album} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

// ---- playlists ----------------------------------------------------------------------

function PlaylistView({ id }: { id: string }) {
  const liked = useMusicLibrary((library) => library.liked);
  const playlists = useMusicLibrary((library) => library.playlists);
  const [renaming, setRenaming] = useState(false);
  const playlist: Playlist | undefined = useMemo(
    () => (id === LIKED ? { id: LIKED, name: "liked songs", tracks: liked, created: 0 } : playlists.find((p) => p.id === id)),
    [id, liked, playlists],
  );
  if (!playlist) {
    return (
      <div className="music-empty">
        <p className="music-status">this playlist is gone</p>
        <Button onClick={() => navigate({ name: "music" })}>back to music</Button>
      </div>
    );
  }
  const own = id !== LIKED;
  const more = (): MenuItem[] => [
    ...queueItems(playlist.tracks),
    ...(own
      ? [
          { label: "rename", icon: "sliders-horizontal" as const, onSelect: () => setRenaming(true) },
          {
            label: "delete playlist",
            icon: "trash" as const,
            danger: true,
            onSelect: () => {
              deletePlaylist(id);
              navigate({ name: "music" });
            },
          },
        ]
      : []),
  ];
  return (
    <>
      <DetailHead
        art={own ? <PlaylistArt playlist={playlist} size={200} /> : <LikedArt size={200} />}
        kind="playlist"
        title={playlist.name}
        meta={playlist.tracks.length ? `${songCount(playlist.tracks.length)} · ${totalTime(playlist.tracks)}` : ""}
        tracks={playlist.tracks}
        more={playlist.tracks.length || own ? more : undefined}
      />
      {playlist.tracks.length ? (
        <TrackList tracks={playlist.tracks} showAlbum playlist={id} />
      ) : (
        <p className="music-status">{own ? "add songs from their menu, under add to playlist" : "songs you like show up here"}</p>
      )}
      {own && (
        <NameDialog
          open={renaming}
          title="rename playlist"
          action="rename"
          initial={playlist.name}
          onClose={() => setRenaming(false)}
          onSubmit={(name) => {
            renamePlaylist(id, name);
            setRenaming(false);
          }}
        />
      )}
    </>
  );
}

// ---- shared layout ---------------------------------------------------------------------

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="music-section">
      <h2 className="music-section-title">{title}</h2>
      {children}
    </section>
  );
}

type DetailHeadProps = {
  art: ReactNode;
  kind: string;
  title: string;
  byline?: ReactNode;
  meta?: string;
  tracks: Track[];
  more?: () => MenuItem[];
};

function DetailHead({ art, kind, title, byline, meta, tracks, more }: DetailHeadProps) {
  return (
    <header className="music-detail">
      <BackButton />
      <div className="music-detail-art">{art}</div>
      <div className="music-detail-text">
        <span className="music-detail-kind">{kind}</span>
        <h1 className="music-detail-title">{title}</h1>
        {byline && <p className="music-detail-byline">{byline}</p>}
        {meta && <p className="music-detail-meta">{meta}</p>}
        <div className="music-detail-actions">
          <Button variant="primary" icon="play" disabled={!tracks.length} onClick={() => playTracks(tracks, 0, { shuffle: false })}>
            play
          </Button>
          <Button icon="shuffle" disabled={!tracks.length} onClick={() => playTracks(tracks, 0, { shuffle: true })}>
            shuffle
          </Button>
          {more && <MenuButton label={`more for ${title}`} items={more} />}
        </div>
      </div>
    </header>
  );
}

function BackButton() {
  return (
    <a className="music-back btn btn-plain sl squish is-sm" href={formatRoute({ name: "music" })}>
      <Icon name="arrow-left" size={16} />
      music
    </a>
  );
}

function DetailSkeleton({ round }: { round?: boolean }) {
  return (
    <header className="music-detail is-skeleton" aria-busy="true">
      <BackButton />
      <div className="music-detail-art">
        <span className={["music-art", round ? "is-round" : ""].filter(Boolean).join(" ")} style={{ width: 200, height: 200 }} />
      </div>
      <div className="music-detail-text">
        <span className="music-skeleton-line" style={{ width: 80 }} />
        <span className="music-skeleton-line is-title" />
        <span className="music-skeleton-line" style={{ width: 160 }} />
      </div>
    </header>
  );
}

function ErrorLine({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="music-empty">
      <p className="music-status is-error">{message}</p>
      <Button onClick={retry}>retry</Button>
    </div>
  );
}

function NameDialog({
  open, title, action, initial = "", onClose, onSubmit,
}: { open: boolean; title: string; action: string; initial?: string; onClose: () => void; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  useEffect(() => {
    if (open) setName(initial);
  }, [open, initial]);
  return (
    <Dialog open={open} onClose={onClose} title={title} width={380}>
      <form
        className="music-name-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(name);
        }}
      >
        <TextField aria-label="Playlist name" placeholder="playlist name" maxLength={PLAYLIST_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} />
        <div className="music-name-actions">
          <Button variant="plain" onClick={onClose}>
            cancel
          </Button>
          <Button variant="primary" type="submit">
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
