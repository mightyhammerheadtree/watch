import {
  api,
  cardMeta,
  createSession,
  detailMeta,
  details,
  episodeName,
  proxyUrl,
  readBrowseType,
  realSeasons,
  saveBrowseType,
  search,
  season,
  toVtt,
  stream,
  toggleTarget,
  trending,
  typeOf,
  yearOf,
  captionBlob,
  captions,
  englishCaption,
  streamLabel,
  TYPE_KEY,
} from "./api";

function stubFetch(body: unknown, status = 200) {
  const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("requests", () => {
  it("builds the legacy endpoints", async () => {
    const fetch = stubFetch({ results: [], total_pages: 1 });
    await trending("all", 2);
    await trending("tv");
    await details("movie", "550");
    await season(1396, 3);
    const urls = fetch.mock.calls.map(([url]) => url);
    expect(urls).toEqual([
      "api/movies/trending/all/week?page=2",
      "api/movies/trending/tv/week?page=1",
      "api/movies/movie/550",
      "api/movies/tv/1396/season/3",
    ]);
  });

  it("searches multi for All and keeps only movies and shows", async () => {
    const fetch = stubFetch({
      total_pages: 1,
      results: [
        { id: 1, media_type: "movie", title: "A" },
        { id: 2, media_type: "person", name: "P" },
        { id: 3, media_type: "tv", name: "S" },
      ],
    });
    const data = await search("all", "fight club", 1);
    expect(fetch.mock.calls[0]?.[0]).toBe("api/movies/search/multi?query=fight%20club&page=1");
    expect(data.results.map((r) => r.id)).toEqual([1, 3]);
  });

  it("searches one type without filtering", async () => {
    const fetch = stubFetch({ results: [{ id: 9 }] });
    const data = await search("tv", "x");
    expect(fetch.mock.calls[0]?.[0]).toBe("api/movies/search/tv?query=x&page=1");
    expect(data.results).toHaveLength(1);
  });

  it("asks for movie and episode streams and fills in missing lists", async () => {
    const fetch = stubFetch({ streams: [{ url: "u", type: "hls", providerName: "P" }] });
    expect(await stream("movie", 550)).toEqual({ streams: [{ url: "u", type: "hls", providerName: "P" }], captions: [] });
    await stream("tv", 1396, 1, 2);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["api/movies/stream/movie/550", "api/movies/stream/tv/1396/1/2"]);
  });

  it("shares a stream lookup that is already in flight", async () => {
    const fetch = stubFetch({ streams: [], captions: [] });
    const [a, b] = await Promise.all([stream("movie", 7), stream("movie", 7)]);
    expect(a).toBe(b);
    expect(fetch).toHaveBeenCalledTimes(1);
    await stream("movie", 7);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("maps failures to the legacy status lines", async () => {
    stubFetch({ error: "x" }, 404);
    await expect(api("movie/1")).rejects.toThrow("not found");
    stubFetch({ error: "TMDB_API_KEY not configured" }, 500);
    await expect(api("trending/all/week")).rejects.toThrow("the source is not responding");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api("trending/all/week")).rejects.toThrow("the source is not responding");
  });

  it("carries a stream's headers to the proxy", () => {
    expect(proxyUrl("u", { Referer: "https://r.example/" })).toBe(
      "api/movies/proxy?url=u&headers=" + encodeURIComponent('{"Referer":"https://r.example/"}'),
    );
    expect(proxyUrl("u", {})).toBe("api/movies/proxy?url=u");
  });

  it("routes through the server proxy, through breezeApi", () => {
    expect(proxyUrl("https://a.example/x.m3u8?t=1")).toBe("api/movies/proxy?url=https%3A%2F%2Fa.example%2Fx.m3u8%3Ft%3D1");
    window.breezeApi = (path) => "https://api.example" + path;
    try {
      expect(proxyUrl("u")).toBe("https://api.example/api/movies/proxy?url=u");
    } finally {
      delete window.breezeApi;
    }
  });
});

describe("createSession", () => {
  it("drops a response once a newer load has started", async () => {
    const session = createSession();
    const painted: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));

    const load = async (label: string, wait: Promise<void>) => {
      const mine = session.next();
      await wait;
      if (session.isCurrent(mine)) painted.push(label);
    };

    const first = load("slow search", slow);
    await load("fast search", Promise.resolve());
    release();
    await first;
    expect(painted).toEqual(["fast search"]);
  });

  it("retires every token on invalidate, and current() is the latest", () => {
    const session = createSession();
    const token = session.next();
    expect(session.current()).toBe(token);
    session.invalidate();
    expect(session.isCurrent(token)).toBe(false);
  });
});

describe("browse type", () => {
  it("persists under the legacy key and ignores unknown values", () => {
    expect(readBrowseType()).toBe("all");
    saveBrowseType("tv");
    expect(localStorage.getItem(TYPE_KEY)).toBe("tv");
    expect(readBrowseType()).toBe("tv");
    localStorage.setItem(TYPE_KEY, "anime");
    expect(readBrowseType()).toBe("all");
  });
});

describe("mapping", () => {
  it("reads titles, years and types the way the legacy cards did", () => {
    expect(yearOf({ id: 1, release_date: "1999-10-15" })).toBe("1999");
    expect(yearOf({ id: 1 })).toBe("");
    expect(typeOf({ id: 1, first_air_date: "2008-01-20" })).toBe("tv");
    expect(typeOf({ id: 1, media_type: "movie", first_air_date: "2008" })).toBe("movie");
    expect(typeOf({ id: 1 })).toBe("movie");
    expect(cardMeta({ id: 1, name: "S", first_air_date: "2008-01-20" })).toBe("2008 · tv");
  });

  it("builds the detail line with runtime for movies and seasons for shows", () => {
    expect(detailMeta({ id: 1, release_date: "1999-10-15", runtime: 139, vote_average: 8.438 }, "movie")).toBe("1999 · 139 min · 8.4 / 10");
    expect(detailMeta({ id: 1, first_air_date: "2008-01-20", number_of_seasons: 5, vote_average: 8.9 }, "tv")).toBe("2008 · 5 seasons · 8.9 / 10");
    expect(detailMeta({ id: 1, seasons: [{ season_number: 0, name: "Specials" }, { season_number: 1, name: "S1" }] }, "tv")).toBe("1 season");
    expect(detailMeta({ id: 1 }, "movie")).toBe("");
  });

  it("drops specials from the season list and names unnamed episodes", () => {
    expect(realSeasons({ id: 1, seasons: [{ season_number: 0, name: "Specials" }, { season_number: 1, name: "Season 1" }] })).toEqual([
      { season_number: 1, name: "Season 1" },
    ]);
    expect(episodeName({ episode_number: 3, name: "" })).toBe("Episode 3");
  });
});

describe("captions and streams", () => {
  it("converts SRT timestamps to WebVTT", () => {
    expect(toVtt("1\n00:00:01,000 --> 00:00:02,500\nhi\n")).toBe("WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nhi\n");
  });

  it("repairs the BOMs, CRLFs, short timestamps and ASS tags caption files arrive with", () => {
    expect(toVtt("\uFEFF1\r\n0:00:01,5 --> 0:00:02,000\r\n{\\an8}hi 1:00:00,000\r\n")).toBe(
      "WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nhi 1:00:00,000\n",
    );
    expect(toVtt("WEBVTT\nKind: captions\n\n01:02.003 --> 01:04.000 align:start\nhi")).toBe(
      "WEBVTT\nKind: captions\n\n00:01:02.003 --> 00:01:04.000 align:start\nhi",
    );
  });

  it("rebuilds ASS dialogue as WebVTT, without signs, songs or drawings", () => {
    const ass = [
      "\uFEFF[Script Info]",
      "Title: test",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname",
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
      "Dialogue: 0,0:00:05.50,0:00:07.00,Default,,0,0,0,,{\\i1}Second{\\i0}, line\\Nwrapped",
      "Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,First",
      "Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,First",
      "Dialogue: 0,0:00:01.00,0:00:09.00,Signs,,0,0,0,,{\\pos(1,1)}SHOP",
      "Dialogue: 0,0:00:01.00,0:00:09.00,OP Romaji,,0,0,0,,la la",
      "Dialogue: 0,0:00:01.00,0:00:09.00,Default,,0,0,0,,{\\p1}m 0 0 l 1 1",
      "Comment: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,note",
    ].join("\r\n");
    expect(toVtt(ass)).toBe("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nFirst\n\n00:00:05.500 --> 00:00:07.000\nSecond, line\nwrapped\n");
  });

  it("drops OpenSubtitles' advert cue", () => {
    expect(toVtt("1\n00:00:01,000 --> 00:00:02,000\nWatch free at www.osdb.link/x\n\n2\n00:00:03,000 --> 00:00:04,000\nhi\n")).toBe(
      "WEBVTT\n\n2\n00:00:03.000 --> 00:00:04.000\nhi\n",
    );
  });

  it("asks the proxy to re-decode captions that are not UTF-8", async () => {
    const fetch = vi.fn(async () => new Response("1\n00:00:01,000 --> 00:00:02,000\nhi\n"));
    vi.stubGlobal("fetch", fetch);
    const original = URL.createObjectURL;
    URL.createObjectURL = () => "blob:x";
    onTestFinished(() => {
      URL.createObjectURL = original;
    });
    await captionBlob({ url: "https://dl/x.gz", language: "en", type: "srt", hasCorsRestrictions: true, encoding: "CP1252" });
    expect(fetch.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["api/movies/proxy?url=https%3A%2F%2Fdl%2Fx.gz&enc=CP1252"]);
  });

  it("prefers English captions", () => {
    const en = { url: "https://s/en.srt", language: "en", type: "srt", hasCorsRestrictions: true };
    const fr = { url: "https://s/fr.vtt", language: "fr", type: "vtt" };
    expect(englishCaption([fr, en])).toBe(en);
    expect(englishCaption([fr])).toBeUndefined();
    expect(toggleTarget([fr])).toBe(fr);
    expect(toggleTarget([])).toBeUndefined();
  });

  it("loads captions into a text/vtt blob, through the proxy when the host refuses", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url === "https://s/fr.vtt") throw new TypeError("Failed to fetch");
      return new Response("1\n00:00:01,000 --> 00:00:02,000\nsalut\n", { headers: { "content-type": "application/octet-stream" } });
    });
    vi.stubGlobal("fetch", fetch);
    const created: Blob[] = [];
    const original = URL.createObjectURL;
    URL.createObjectURL = (blob: Blob) => (created.push(blob), "blob:x");
    onTestFinished(() => {
      URL.createObjectURL = original;
    });
    expect(await captionBlob({ url: "https://s/fr.vtt", language: "fr", type: "vtt" })).toBe("blob:x");
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["https://s/fr.vtt", "api/movies/proxy?url=https%3A%2F%2Fs%2Ffr.vtt"]);
    expect(created[0]!.type).toBe("text/vtt");
    expect(await created[0]!.text()).toBe("WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\nsalut\n");

    fetch.mockClear();
    await captionBlob({ url: "https://s/en.srt", language: "en", type: "srt", hasCorsRestrictions: true });
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["api/movies/proxy?url=https%3A%2F%2Fs%2Fen.srt"]);

    fetch.mockImplementation(async () => new Response("<html>blocked</html>"));
    await expect(captionBlob({ url: "https://s/x.vtt", language: "en", type: "vtt" })).rejects.toThrow("not a caption file");
  });

  it("asks for late captions per movie and episode", async () => {
    const fetch = stubFetch({ captions: [{ url: "u", language: "en", type: "vtt" }] });
    expect(await captions("tv", 1, 2, 3)).toEqual({ captions: [{ url: "u", language: "en", type: "vtt" }], pending: false });
    expect(fetch.mock.calls[0]![0]).toBe("api/movies/captions/tv/1/2/3");
    stubFetch({ captions: [], pending: true });
    expect(await captions("movie", 1)).toEqual({ captions: [], pending: true });
  });

  it("labels sources with their quality", () => {
    expect(streamLabel({ url: "", type: "file", providerName: "Direct", quality: 1080 })).toBe("Direct (1080)");
    expect(streamLabel({ url: "", type: "hls", providerName: "Direct" })).toBe("Direct");
  });
});
