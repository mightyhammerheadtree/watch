import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  closeSettings, formatRoute, navigate, openSettings, pageRouteOf, parseRoute, resetForTests, showSettingsSection, useRoute, type Route,
} from "./router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([
  ["", { name: "home" }],
  ["#/", { name: "home" }],
  ["#/games", { name: "games" }],
  ["#/movies/tv/1399", { name: "movies", type: "tv", id: "1399" }],
  ["#/manga/pill/123-one-piece/5", { name: "manga", source: "pill", id: "123-one-piece", chapter: "5" }],
  ["#/music/album/154010323538415616", { name: "music", view: "album", id: "154010323538415616" }],
  ["#/chat", { name: "chat" }],
  ["#/chat/dm/42", { name: "chat", space: "dm", channel: "42" }],
  ["#/chat/42/7", { name: "chat", space: "42", channel: "7" }],
  ["#/chat/invite/abc", { name: "chat", invite: "abc" }],
  ["#/chat/42/7/123", { name: "chat", space: "42", channel: "7", message: "123" }],
  ["#/chat/dm/42/123", { name: "chat", space: "dm", channel: "42", message: "123" }],
  ["#/chat/42/7/nope", { name: "chat", space: "42", channel: "7" }],
  ["#/music/playlist", { name: "music" }],
  ["#/music/radio/1", { name: "music" }],
  ["#/settings", { name: "settings", section: "general" }],
  ["#/settings/panic", { name: "settings", section: "panic" }],
  ["#/nope", { name: "home" }],
])("parses %s", (hash, route) => expect(parseRoute(hash)).toEqual(route));

it("round-trips", () => {
  for (const h of ["#/games", "#/movies/movie/27205", "#/music", "#/music/playlist/liked", "#/settings/proxy", "#/browser", "#/chat", "#/chat/dm/42", "#/chat/42/7", "#/chat/42/7/123", "#/chat/dm/42/123", "#/chat/invite/abc"]) expect(formatRoute(parseRoute(h))).toBe(h);
});

it("formats home as #/ and drops optional segments that are missing", () => {
  expect(formatRoute({ name: "home" })).toBe("#/");
  expect(formatRoute({ name: "movies" })).toBe("#/movies");
  expect(formatRoute({ name: "manga", source: "dex" })).toBe("#/manga/dex");
});

it("ignores invalid optional segments instead of guessing", () => {
  expect(parseRoute("#/movies/anime/12")).toEqual({ name: "movies" });
  expect(parseRoute("#/manga/other/1")).toEqual({ name: "manga" });
  expect(parseRoute("#/settings/nope")).toEqual({ name: "settings", section: "general" });
});

it("encodes and decodes ids", () => {
  const route: Route = { name: "manga", source: "dex", id: "a b/c", chapter: "1" };
  const hash = formatRoute(route);
  expect(hash).toBe("#/manga/dex/a%20b%2Fc/1");
  expect(parseRoute(hash)).toEqual(route);
});

it("survives a malformed escape", () => {
  expect(parseRoute("#/movies/tv/%E0%A4%A")).toEqual({ name: "movies", type: "tv", id: "%E0%A4%A" });
});

it("navigate sets the hash and useRoute follows hashchange", async () => {
  const seen: Route[] = [];
  function Probe() {
    seen.push(useRoute());
    return null;
  }
  location.hash = "";
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(createElement(Probe)));
  expect(seen.at(-1)).toEqual({ name: "home" });

  await act(async () => {
    navigate({ name: "settings", section: "cloaking" });
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(location.hash).toBe("#/settings/cloaking");
  expect(seen.at(-1)).toEqual({ name: "settings", section: "cloaking" });
  await act(async () => root.unmount());
});

describe("settings over the page", () => {
  beforeEach(() => resetForTests());

  it("keeps the page that settings covers, home on a fresh load", () => {
    expect(pageRouteOf({ name: "settings", section: "panic" })).toEqual({ name: "home" });
    const manga: Route = { name: "manga", source: "dex", id: "x" };
    expect(pageRouteOf(manga)).toBe(manga);
    expect(pageRouteOf({ name: "settings", section: "general" })).toBe(manga);
    expect(pageRouteOf({ name: "settings", section: "proxy" })).toBe(manga);
  });

  const hashChange = (hash: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no hashchange to ${hash}, at ${location.hash}`)), 2000);
      const check = () => {
        if (location.hash !== hash) return;
        clearTimeout(timer);
        window.removeEventListener("hashchange", check);
        resolve();
      };
      window.addEventListener("hashchange", check);
      check();
    });

  it("closing what openSettings opened pops its entry, so Back then leaves the page", async () => {
    location.hash = "#/before";
    location.hash = "#/manga/dex";
    pageRouteOf(parseRoute(location.hash));
    openSettings("panic");
    expect(location.hash).toBe("#/settings/panic");
    pageRouteOf(parseRoute(location.hash));
    showSettingsSection("credits");
    closeSettings();
    await hashChange("#/manga/dex");
    pageRouteOf(parseRoute(location.hash));
    // History is as it was before opening: one Back goes to the page before.
    history.back();
    await hashChange("#/before");
  });

  it("a deep link closes by replacing the settings entry with the page it covered", () => {
    location.hash = "#/settings/appearance";
    const length = history.length;
    pageRouteOf({ name: "movies", type: "tv", id: "1399" });
    pageRouteOf({ name: "settings", section: "appearance" });
    showSettingsSection("credits");
    expect(location.hash).toBe("#/settings/credits");
    closeSettings();
    expect(location.hash).toBe("#/movies/tv/1399");
    expect(history.length).toBe(length);
  });

  it("replaces instead of going Back when a frame added history while settings was open", () => {
    location.hash = "#/browser";
    pageRouteOf({ name: "browser" });
    openSettings("general");
    pageRouteOf({ name: "settings", section: "general" });
    // Stands in for a proxied frame's navigation joining the session history.
    location.hash = "#/settings/proxy";
    const back = vi.spyOn(history, "back");
    closeSettings();
    expect(back).not.toHaveBeenCalled();
    expect(location.hash).toBe("#/browser");
    back.mockRestore();
  });

  it("reopens on the section shown last", () => {
    location.hash = "";
    openSettings();
    expect(location.hash).toBe("#/settings/general");
    pageRouteOf({ name: "settings", section: "panic" });
    location.hash = "";
    openSettings();
    expect(location.hash).toBe("#/settings/panic");
  });
});
