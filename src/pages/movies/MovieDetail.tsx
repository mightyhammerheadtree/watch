// A movie or show (#/movies/:type/:id), ported from showDetail and
// loadEpisodes in assets/js/b.movies.js: the backdrop fading into the page,
// the poster and facts, Play for a movie, and a season's episodes for a show.
import { useEffect, useState } from "react";
import { navigate } from "../../app/router";
import { openMovie } from "../../stores/ui";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { Select } from "../../ui/Select";
import {
  createSession,
  detailMeta,
  details,
  episodeCode,
  episodeName,
  imageUrl,
  realSeasons,
  season as fetchSeason,
  titleOf,
  type Details,
  type Episode,
  type MediaType,
} from "./api";
import "./movies.css";

type Load<T> = { kind: "loading" } | { kind: "ready"; data: T } | { kind: "error"; message: string };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Kept per page: a stale response from an earlier title or season is dropped.
function useSession() {
  const [session] = useState(createSession);
  useEffect(() => () => session.invalidate(), [session]);
  return session;
}

export function MovieDetail({ type, id }: { type: MediaType; id: string }) {
  const [state, setState] = useState<Load<Details>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const session = useSession();

  useEffect(() => {
    const mine = session.next();
    setState({ kind: "loading" });
    document.getElementById("content")?.scrollTo(0, 0);
    details(type, id).then(
      (data) => session.isCurrent(mine) && setState({ kind: "ready", data }),
      (error: unknown) => session.isCurrent(mine) && setState({ kind: "error", message: messageOf(error) }),
    );
  }, [type, id, attempt, session]);

  const data = state.kind === "ready" ? state.data : null;
  const backdrop = imageUrl(data?.backdrop_path, "w1280");

  return (
    <div className="movies">
      {backdrop && (
        <div className="movies-backdrop">
          <img src={backdrop} alt="" referrerPolicy="no-referrer" draggable={false} />
        </div>
      )}
      <section className={["movies-view", "movies-detail", backdrop ? "has-backdrop" : ""].filter(Boolean).join(" ")}>
        <IconButton className="movies-back" icon="arrow-left" label="Back" onClick={() => navigate({ name: "movies" })} />
        {state.kind === "loading" && (
          <p className="movies-status" role="status">
            loading...
          </p>
        )}
        {state.kind === "error" && (
          <div className="movies-foot" role="alert">
            <p className="movies-status is-error">{state.message}</p>
            <Button className="movies-more" onClick={() => setAttempt((n) => n + 1)}>
              retry
            </Button>
          </div>
        )}
        {data && <DetailBody key={`${type}:${id}`} type={type} id={id} data={data} />}
      </section>
    </div>
  );
}

function DetailBody({ type, id, data }: { type: MediaType; id: string; data: Details }) {
  const title = titleOf(data);
  const poster = imageUrl(data.poster_path, "w500");
  const meta = detailMeta(data, type);
  const thumb = imageUrl(data.poster_path, "w300") ?? undefined;
  const seasons = type === "tv" ? realSeasons(data) : [];

  return (
    <>
      <div className="movies-detail-top">
        <div className="movies-detail-art">{poster && <img src={poster} alt={title} referrerPolicy="no-referrer" draggable={false} />}</div>
        <div className="movies-detail-text">
          <h1 className="movies-detail-title">{title}</h1>
          {meta && <p className="movies-detail-meta">{meta}</p>}
          {data.genres && data.genres.length > 0 && (
            <div className="movies-genres">
              {data.genres.map((genre) => (
                <span key={genre.id ?? genre.name} className="movies-genre">
                  {genre.name}
                </span>
              ))}
            </div>
          )}
          {data.overview && <p className="movies-detail-desc">{data.overview}</p>}
          {type === "movie" && (
            <Button
              variant="primary"
              icon="play"
              className="movies-play"
              onClick={() => openMovie({ type: "movie", id: Number(id), title, image: thumb })}
            >
              Play
            </Button>
          )}
        </div>
      </div>
      {seasons.length > 0 && <Seasons showId={id} showTitle={title} image={thumb} seasons={seasons} />}
    </>
  );
}

function Seasons({ showId, showTitle, image, seasons }: { showId: string; showTitle: string; image?: string; seasons: ReturnType<typeof realSeasons> }) {
  const [selected, setSelected] = useState(seasons[0]!.season_number);
  const [state, setState] = useState<Load<Episode[]>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const session = useSession();

  useEffect(() => {
    const mine = session.next();
    setState({ kind: "loading" });
    fetchSeason(showId, selected).then(
      (data) => session.isCurrent(mine) && setState({ kind: "ready", data: data.episodes ?? [] }),
      (error: unknown) => session.isCurrent(mine) && setState({ kind: "error", message: messageOf(error) }),
    );
  }, [showId, selected, attempt, session]);

  const options = seasons.map((s) => ({ value: s.season_number, label: s.name || `Season ${s.season_number}` }));

  return (
    <div className="movies-seasons">
      <Select className="movies-season-select" label="Season" value={selected} options={options} onChange={setSelected} />
      <div className="movies-episodes">
        {state.kind === "loading" && (
          <p className="movies-status" role="status">
            loading...
          </p>
        )}
        {state.kind === "error" && (
          <div className="movies-foot" role="alert">
            <p className="movies-status is-error">{state.message}</p>
            <Button className="movies-more" onClick={() => setAttempt((n) => n + 1)}>
              retry
            </Button>
          </div>
        )}
        {state.kind === "ready" && state.data.length === 0 && <p className="movies-status">no episodes</p>}
        {state.kind === "ready" &&
          state.data.map((episode) => (
            <button
              key={episode.episode_number}
              type="button"
              className="movies-episode sl"
              onClick={() =>
                openMovie({ type: "tv", id: Number(showId), title: showTitle, season: selected, episode: episode.episode_number, image })
              }
            >
              <span className="movies-episode-num">{episodeCode(selected, episode.episode_number)}</span>
              <span className="movies-episode-name">{episodeName(episode)}</span>
              {episode.runtime ? <span className="movies-episode-time">{episode.runtime} min</span> : null}
            </button>
          ))}
      </div>
    </div>
  );
}
