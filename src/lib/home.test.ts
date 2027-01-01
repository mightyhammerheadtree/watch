import { SEARCH_SPLASHES, clockDate, clockTime, pickSplashText, playedAgo } from "./home";

describe("pickSplashText", () => {
  it("uses the supplied random value to select a splash", () => {
    expect(pickSplashText(() => 0)).toBe(SEARCH_SPLASHES[0]);
    expect(pickSplashText(() => 0.5)).toBe(SEARCH_SPLASHES[Math.floor(SEARCH_SPLASHES.length / 2)]);
    expect(pickSplashText(() => 0.999)).toBe(SEARCH_SPLASHES[SEARCH_SPLASHES.length - 1]);
  });

  it("works without a random source", () => {
    expect(SEARCH_SPLASHES).toContain(pickSplashText());
  });
});

describe("clock", () => {
  const at = new Date(2026, 9, 20, 14, 14);

  it("words the date in lowercase", () => {
    expect(clockDate(at)).toBe("tuesday, oct 20");
  });

  it("follows the locale's 12 or 24 hour clock, in lowercase", () => {
    expect(clockTime(at, "en-US")).toBe("2:14 pm");
    expect(clockTime(at, "en-GB")).toBe("14:14");
    expect(clockTime(new Date(2026, 9, 20, 9, 5), "de-DE")).toBe("09:05");
  });
});

describe("playedAgo", () => {
  const now = new Date(2026, 9, 20, 14, 0).getTime();
  const minute = 60_000;
  const hour = 60 * minute;

  it("says how long ago, with a verb for the kind", () => {
    expect(playedAgo("game", now - 20_000, now)).toBe("played just now");
    expect(playedAgo("game", now - 5 * minute, now)).toBe("played 5 minutes ago");
    expect(playedAgo("movie", now - 3 * hour, now)).toBe("watched 3 hours ago");
    expect(playedAgo("tv", now - 26 * hour, now)).toBe("watched yesterday");
    expect(playedAgo("manga", now - 3 * 24 * hour, now)).toBe("read 3 days ago");
    expect(playedAgo("game", now - 9 * 24 * hour, now)).toBe("played last week");
    expect(playedAgo("game", now - 70 * 24 * hour, now)).toBe("played 2 months ago");
  });

  it("drops the time when it is unknown or in the future", () => {
    expect(playedAgo("game", 0, now)).toBe("played");
    expect(playedAgo("game", now + hour, now)).toBe("played just now");
  });
});
