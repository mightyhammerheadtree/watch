// The series and its chapter list, for the detail page and the reader. The
// api keeps the last series, so moving between them paints at once.
import { useEffect, useState } from "react";
import { recordRecent } from "../../stores/library";
import { createSession, imageUrl, loadSeries, peekSeries, recentId, type SeriesData, type Source } from "./api";

export type Load<T> = { kind: "loading" } | { kind: "ready"; data: T } | { kind: "error"; message: string };

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Loads the series and its chapters (shared with the reader through the api
 * cache) and records the series as a recent once it has loaded.
 */
export function useSeries(source: Source, id: string): [Load<SeriesData>, () => void] {
  const [state, setState] = useState<Load<SeriesData>>(() => {
    const known = peekSeries(source, id);
    return known ? { kind: "ready", data: known } : { kind: "loading" };
  });
  const [attempt, setAttempt] = useState(0);
  const [session] = useState(createSession);

  useEffect(() => () => session.invalidate(), [session]);

  useEffect(() => {
    const mine = session.next();
    if (!peekSeries(source, id)) setState({ kind: "loading" });
    loadSeries(source, id).then(
      (data) => {
        if (!session.isCurrent(mine)) return;
        setState({ kind: "ready", data });
        recordRecent({ kind: "manga", id: recentId(source, id), title: data.info.title, image: imageUrl(data.info.cover) || undefined });
      },
      (error: unknown) => session.isCurrent(mine) && setState({ kind: "error", message: messageOf(error) }),
    );
  }, [source, id, attempt, session]);

  return [state, () => setAttempt((n) => n + 1)];
}

