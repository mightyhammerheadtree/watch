// Importing a public Spotify playlist or album into the library. The server
// reads Spotify's list (titles, artists, lengths: no ids this catalogue
// knows), and each song is then looked up in the catalogue here and matched
// by title, artist and length. Songs with no confident match are left out.
import { search, spotifyList, type SpotifyTrack, type SpotifyType, type Track } from "./api";

/** Spotify's embed page, the only list it gives without a login, stops here. */
export const SPOTIFY_PLAYLIST_LIMIT = 100;
const CONCURRENCY = 4;

export type SpotifyLink = { type: SpotifyType; id: string };

/**
 * open.spotify.com/playlist/<id> (also /intl-xx/ and /embed/ forms, with any
 * query) or spotify:playlist:<id>; the same for albums.
 */
export function parseSpotifyLink(input: string): SpotifyLink | null {
  const text = input.trim();
  const uri = /^spotify:(playlist|album):([A-Za-z0-9]{22})$/.exec(text);
  if (uri) return { type: uri[1] as SpotifyType, id: uri[2]! };
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.hostname !== "open.spotify.com" && url.hostname !== "play.spotify.com") return null;
  const path = /^(?:\/intl-[a-z-]+)?(?:\/embed)?\/(playlist|album)\/([A-Za-z0-9]{22})\/?$/i.exec(url.pathname);
  return path ? { type: path[1]!.toLowerCase() as SpotifyType, id: path[2]! } : null;
}

// What two catalogues spell differently: accents, case, "(feat. …)",
// " - Remastered 2011", "&", punctuation.
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s[-–—]\s.*$/, "")
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/\b(?:feat|ft|featuring)\b.*$/, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function titleScore(candidate: string, wanted: string): number {
  if (!candidate || !wanted) return 0;
  if (candidate === wanted) return 3;
  const [short, long] = candidate.length < wanted.length ? [candidate, wanted] : [wanted, candidate];
  return short.length >= 4 && long.includes(short) ? 2 : 0;
}

function artistScore(candidate: string[], wanted: string[]): number {
  if (candidate.some((name) => wanted.includes(name))) return 2;
  return candidate.some((name) => wanted.some((other) => name.length >= 3 && other.length >= 3 && (name.includes(other) || other.includes(name)))) ? 1 : 0;
}

function durationScore(candidate: number, wanted: number): number {
  if (!candidate || !wanted) return 0;
  const diff = Math.abs(candidate - wanted);
  return diff <= 2000 ? 2 : diff <= 7000 ? 1 : diff > 20000 ? -3 : 0;
}

/** The catalogue song that is this Spotify song, or null when none is convincing. */
export function bestMatch(candidates: Track[], wanted: SpotifyTrack): Track | null {
  const title = normalize(wanted.title);
  const artists = wanted.artists.map(normalize).filter(Boolean);
  let best: Track | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const t = titleScore(normalize(candidate.title), title);
    const a = artistScore(candidate.artists.map((artist) => normalize(artist.name)), artists);
    const d = durationScore(candidate.duration, wanted.duration);
    // A title alone is not enough unless the length agrees to the second.
    const convincing = (t >= 2 && a >= 1) || (t === 3 && d === 2);
    const score = t + a + d;
    if (convincing && score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

async function findTrack(wanted: SpotifyTrack, signal: AbortSignal): Promise<Track | null> {
  const title = wanted.title.replace(/\s[-–—]\s.*$/, "").replace(/[([{][^)\]}]*[)\]}]/g, " ").replace(/\s+/g, " ").trim() || wanted.title;
  // Title and artist first; the title alone finds songs the catalogue files
  // under a differently spelled artist.
  const queries = [wanted.artists[0] ? `${title} ${wanted.artists[0]}` : title, title];
  for (const query of new Set(queries)) {
    const results = await search(query, signal);
    const match = bestMatch(results.tracks, wanted);
    if (match) return match;
  }
  return null;
}

export type SpotifyImport = {
  name: string;
  matched: Track[];
  missing: SpotifyTrack[];
  /** Spotify gave the first SPOTIFY_PLAYLIST_LIMIT songs; the playlist may hold more. */
  capped: boolean;
};

/** Reads the Spotify list and matches every song, reporting each one done. */
export async function importSpotify(
  link: SpotifyLink,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<SpotifyImport> {
  const list = await spotifyList(link.type, link.id, signal);
  const found: (Track | null)[] = new Array(list.tracks.length).fill(null);
  let next = 0;
  let done = 0;
  onProgress(0, list.tracks.length);
  const worker = async () => {
    while (next < list.tracks.length) {
      const index = next++;
      try {
        found[index] = await findTrack(list.tracks[index]!, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        // One failed lookup leaves that song out, not the whole import.
      }
      onProgress(++done, list.tracks.length);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const seen = new Set<string>();
  const matched = found.filter((track): track is Track => track !== null && !seen.has(track.id) && Boolean(seen.add(track.id)));
  return {
    name: list.name,
    matched,
    missing: list.tracks.filter((_, index) => found[index] === null),
    capped: link.type === "playlist" && list.tracks.length >= SPOTIFY_PLAYLIST_LIMIT,
  };
}
