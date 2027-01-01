import type { SearchResults, SpotifyList, Track } from "./api";
import { bestMatch, importSpotify, parseSpotifyLink } from "./spotify";

const api = vi.hoisted(() => ({ search: vi.fn(), spotifyList: vi.fn() }));
vi.mock("./api", () => api);

const ID = "37i9dQZF1DXcBWIGoYBM5M";

function track(id: string, title: string, artists: string[], duration: number): Track {
  return { id, title, artists: artists.map((name, i) => ({ id: `${id}a${i}`, name })), album: { id: "al", title: "Album" }, art: "", duration, explicit: false, isrc: "" };
}

it("reads playlist and album links in their usual forms", () => {
  expect(parseSpotifyLink(`https://open.spotify.com/playlist/${ID}?si=abc123`)).toEqual({ type: "playlist", id: ID });
  expect(parseSpotifyLink(`open.spotify.com/intl-de/album/${ID}`)).toEqual({ type: "album", id: ID });
  expect(parseSpotifyLink(`https://open.spotify.com/embed/playlist/${ID}`)).toEqual({ type: "playlist", id: ID });
  expect(parseSpotifyLink(`spotify:playlist:${ID}`)).toEqual({ type: "playlist", id: ID });
  expect(parseSpotifyLink(`https://open.spotify.com/track/${ID}`)).toBeNull();
  expect(parseSpotifyLink(`https://evil.example/playlist/${ID}`)).toBeNull();
  expect(parseSpotifyLink("just some words")).toBeNull();
});

it("matches across feat. credits, remaster suffixes and accents", () => {
  const wanted = { title: "Mr. Brightside - Remastered 2011", artists: ["The Killers"], duration: 222000 };
  const right = track("1", "Mr. Brightside", ["The Killers"], 222973);
  expect(bestMatch([track("2", "Somebody Told Me", ["The Killers"], 197200), right], wanted)).toBe(right);

  const feat = track("3", "Global Warming (feat. Sensato)", ["Pitbull", "Sensato"], 85400);
  expect(bestMatch([feat], { title: "Global Warming", artists: ["Pitbull"], duration: 85400 })).toBe(feat);

  const accented = track("4", "Despacito", ["Luis Fonsi", "Daddy Yankee"], 229000);
  expect(bestMatch([accented], { title: "Despacito", artists: ["Luís Fonsi"], duration: 229500 })).toBe(accented);
});

it("leaves a song out rather than guess", () => {
  // Same artist, different song: the search's top result for "BbY WOW KAROL G".
  expect(bestMatch([track("5", "+57", ["KAROL G", "Feid"], 298130)], { title: "BbY WOW", artists: ["KAROL G"], duration: 225834 })).toBeNull();
  // Same title by someone else, and a length far off.
  expect(bestMatch([track("6", "Hello", ["Lionel Richie"], 250000)], { title: "Hello", artists: ["Adele"], duration: 295000 })).toBeNull();
});

it("imports what it finds once each, and says when Spotify cut the playlist short", async () => {
  const list: SpotifyList = {
    name: "Mix",
    type: "playlist",
    tracks: Array.from({ length: 100 }, (_, i) => ({ title: i % 2 ? "Missing Song" : "Mr. Brightside", artists: ["The Killers"], duration: 222000 })),
  };
  api.spotifyList.mockResolvedValue(list);
  api.search.mockImplementation(async (query: string): Promise<SearchResults> => ({
    tracks: query.startsWith("Mr. Brightside") ? [track("1", "Mr. Brightside", ["The Killers"], 222973)] : [],
    albums: [],
    artists: [],
  }));
  const progress: number[] = [];
  const result = await importSpotify({ type: "playlist", id: ID }, (done) => progress.push(done), new AbortController().signal);
  expect(result.name).toBe("Mix");
  expect(result.matched.map((t) => t.id)).toEqual(["1"]);
  expect(result.missing).toHaveLength(50);
  expect(result.capped).toBe(true);
  expect(progress.at(-1)).toBe(100);
});
