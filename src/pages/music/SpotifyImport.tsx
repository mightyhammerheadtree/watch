// "import from spotify": paste a public playlist or album link, watch its songs
// get matched against the catalogue, and get a new playlist of the ones found.
import { useEffect, useRef, useState } from "react";
import { navigate } from "../../app/router";
import { createPlaylist } from "../../stores/music";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import { importSpotify, parseSpotifyLink, SPOTIFY_PLAYLIST_LIMIT, type SpotifyImport } from "./spotify";

type State =
  | { kind: "idle"; error?: string }
  | { kind: "running"; done: number; total: number }
  | { kind: "done"; result: SpotifyImport; playlistId: string | null };

const MISSING_SHOWN = 8;

export function SpotifyImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [link, setLink] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const running = useRef<AbortController | null>(null);

  // A fresh start each time it opens; closing stops a running import.
  useEffect(() => {
    if (!open) return;
    setLink("");
    setState({ kind: "idle" });
    return () => running.current?.abort();
  }, [open]);

  async function start() {
    const parsed = parseSpotifyLink(link);
    if (!parsed) {
      setState({ kind: "idle", error: "paste a link to a spotify playlist or album" });
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setState({ kind: "running", done: 0, total: 0 });
    try {
      const result = await importSpotify(parsed, (done, total) => setState({ kind: "running", done, total }), controller.signal);
      if (controller.signal.aborted) return;
      const playlistId = result.matched.length ? createPlaylist(result.name, result.matched) : null;
      setState({ kind: "done", result, playlistId });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      setState({ kind: "idle", error: message === "not found" ? "spotify has no public playlist or album at that link" : message });
    } finally {
      if (running.current === controller) running.current = null;
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="import from spotify" width={420}>
      {state.kind === "done" ? (
        <Summary result={state.result} playlistId={state.playlistId} onClose={onClose} />
      ) : (
        <form
          className="music-name-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (state.kind !== "running") void start();
          }}
        >
          <TextField
            aria-label="Spotify playlist or album link"
            placeholder="https://open.spotify.com/playlist/…"
            autoComplete="off"
            spellCheck={false}
            value={link}
            disabled={state.kind === "running"}
            onChange={(event) => setLink(event.target.value)}
          />
          {state.kind === "running" ? (
            <div className="music-import-progress" role="status">
              <span>{state.total ? `matching songs… ${state.done} of ${state.total}` : "reading the playlist…"}</span>
              <progress max={state.total || 1} value={state.done} />
            </div>
          ) : (
            <p className={`music-import-note${state.error ? " is-error" : ""}`} role={state.error ? "alert" : undefined}>
              {state.error ?? `public playlists and albums. spotify only shares the first ${SPOTIFY_PLAYLIST_LIMIT} songs of a playlist.`}
            </p>
          )}
          <div className="music-name-actions">
            <Button variant="plain" onClick={onClose}>
              cancel
            </Button>
            <Button variant="primary" type="submit" disabled={state.kind === "running"}>
              import
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Summary({ result, playlistId, onClose }: { result: SpotifyImport; playlistId: string | null; onClose: () => void }) {
  const total = result.matched.length + result.missing.length;
  return (
    <div className="music-name-form">
      <p className="music-import-note">
        {result.matched.length
          ? `found ${result.matched.length} of ${total} songs from “${result.name}” and made a playlist of them.`
          : `none of the ${total} songs from “${result.name}” are in the catalogue.`}
        {result.capped && ` spotify only shared the first ${SPOTIFY_PLAYLIST_LIMIT} songs.`}
      </p>
      {result.missing.length > 0 && (
        <div className="music-import-missing">
          <span>not found:</span>
          <ul>
            {result.missing.slice(0, MISSING_SHOWN).map((track, index) => (
              <li key={index}>
                {track.title} — {track.artists.join(", ")}
              </li>
            ))}
          </ul>
          {result.missing.length > MISSING_SHOWN && <span>and {result.missing.length - MISSING_SHOWN} more</span>}
        </div>
      )}
      <div className="music-name-actions">
        <Button variant="plain" onClick={onClose}>
          close
        </Button>
        {playlistId && (
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              navigate({ name: "music", view: "playlist", id: playlistId });
            }}
          >
            open playlist
          </Button>
        )}
      </div>
    </div>
  );
}
