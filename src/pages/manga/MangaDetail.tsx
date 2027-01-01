// A series (#/manga/:source/:id), ported from showDetail in
// assets/js/b.manga.js: the cover and facts, Start reading, and the chapter
// list. Opening a series records it in the recents for "jump back in".
import { useEffect } from "react";
import { navigate } from "../../app/router";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { chapterLabel, detailMeta, imageUrl, otherSource, SOURCES, type SeriesData, type Source } from "./api";
import { useSeries } from "./useSeries";
import "./manga.css";

export function MangaDetail({ source, id }: { source: Source; id: string }) {
  const [state, retry] = useSeries(source, id);

  useEffect(() => {
    document.getElementById("content")?.scrollTo(0, 0);
  }, [source, id]);

  return (
    <div className="manga">
      <section className="manga-view manga-detail">
        <IconButton className="manga-back" icon="arrow-left" label="Back" onClick={() => navigate({ name: "manga" })} />
        {state.kind === "loading" && (
          <p className="manga-status" role="status">
            loading...
          </p>
        )}
        {state.kind === "error" && (
          <div className="manga-foot" role="alert">
            <p className="manga-status is-error">{state.message}</p>
            <Button className="manga-more" onClick={retry}>
              retry
            </Button>
          </div>
        )}
        {state.kind === "ready" && <DetailBody source={source} id={id} data={state.data} />}
      </section>
    </div>
  );
}

function DetailBody({ source, id, data }: { source: Source; id: string; data: SeriesData }) {
  const { info, chapters } = data;
  const cover = imageUrl(info.cover);
  const meta = detailMeta(info);
  const open = (chapter: string) => navigate({ name: "manga", source, id, chapter });
  // Both sources list oldest first, which is reading order; the list shows the newest first.
  const newestFirst = [...chapters].reverse();

  return (
    <>
      <div className="manga-detail-top">
        <div className="manga-detail-art">{cover && <img src={cover} alt={info.title} referrerPolicy="no-referrer" draggable={false} />}</div>
        <div className="manga-detail-text">
          <h1 className="manga-detail-title">{info.title}</h1>
          {meta && <p className="manga-detail-meta">{meta}</p>}
          {info.tags.length > 0 && (
            <div className="manga-tags">
              {info.tags.map((tag) => (
                <span key={tag} className="manga-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {info.description && <p className="manga-detail-desc">{info.description}</p>}
          {chapters.length > 0 && (
            <Button variant="primary" className="manga-start" onClick={() => open(chapters[0]!.id)}>
              Start reading
            </Button>
          )}
        </div>
      </div>

      <div className="manga-chapters">
        {chapters.length === 0 && (
          <p className="manga-status">
            no english chapters on {SOURCES[source].label}, try {SOURCES[otherSource(source)].label}
          </p>
        )}
        {newestFirst.map((chapter) => (
          <button key={chapter.id} type="button" className="manga-chapter sl" onClick={() => open(chapter.id)}>
            <span className="manga-chapter-name">{chapterLabel(chapter)}</span>
            {chapter.pages > 0 && <span className="manga-chapter-pages">{chapter.pages}p</span>}
          </button>
        ))}
      </div>
    </>
  );
}
