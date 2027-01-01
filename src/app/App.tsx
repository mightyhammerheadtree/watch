import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useSettings } from "../stores/settings";
import { installAds, noteGameLaunch } from "../lib/ads";
import { inLoaderFrame, mirrorTitleToLoader } from "../lib/loader";
import { setGamesOpen, uiStore } from "../stores/ui";
import { applySettings } from "./applySettings";
import { formatRoute, pageRouteOf, parseRoute, useRoute, type Route, type SettingsSection } from "./router";
import { Home } from "../pages/home/Home";
import { GamePlayer } from "../overlays/GamePlayer";
import { WhatsNew } from "../overlays/WhatsNew";
import { RobloxGuide } from "../overlays/RobloxGuide";
import { MoviePlayer } from "../overlays/MoviePlayer/MoviePlayer";
import { MovieDetail } from "../pages/movies/MovieDetail";
import { MoviesPage } from "../pages/movies/MoviesPage";
import { BrowserPage } from "../pages/browser/BrowserPage";
import { MangaDetail } from "../pages/manga/MangaDetail";
import { MangaPage } from "../pages/manga/MangaPage";
import { MangaReader } from "../pages/manga/MangaReader";
import { MusicPage } from "../pages/music/MusicPage";
import { MusicToast } from "../pages/music/parts";
import { NowPlaying } from "../overlays/NowPlaying";
import { SettingsDialog } from "../pages/settings/SettingsDialog";
import { AnnounceBanner } from "./AnnounceBanner";
import { LazyBoundary } from "./LazyBoundary";
import { Shell } from "./Shell";
import { useWhatsNewAutoOpen } from "./useAnnouncements";
import { useDocumentBehaviours } from "./useDocumentBehaviours";
import { usePresence } from "../ui/motion";
import { usePressFeedback } from "../ui/press";
const ChatPage = lazy(() => import("../pages/chat/ChatPage").then((module) => ({ default: module.ChatPage })));

// Which page is showing, for the settle when it changes. Switching the manga
// source keeps the page (the route only remembers the choice), and the old
// #/games link is home.
function pageKey(page: Route): string {
  if (page.name === "games") return "home";
  if (page.name === "movies") return ["movies", page.type, page.id].join(":");
  if (page.name === "manga") return page.id ? ["manga", page.source, page.id, page.chapter].join(":") : "manga";
  if (page.name === "music") return ["music", page.view, page.id].filter(Boolean).join(":");
  return page.name;
}

export function App() {
  const route = useRoute();
  // Settings is a dialog over the page you were on, so the page follows the
  // route underneath it.
  const page = useMemo(() => pageRouteOf(route), [route]);
  const settings = useSettings();
  useDocumentBehaviours();
  // The ripple and the press squish, for every .sl / .squish in the app.
  usePressFeedback();
  // A returning visitor with something unseen gets What's new opened once.
  useWhatsNewAutoOpen();
  // Settings is closed by the route, so App keeps it up for its exit, on the
  // section it was showing.
  const settings_ = usePresence(route.name === "settings");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  if (route.name === "settings" && route.section !== settingsSection) setSettingsSection(route.section);
  // The browser mounts the first time it opens and then stays, hidden, so
  // its tabs and iframes survive a trip to another page.
  const [browserOpened, setBrowserOpened] = useState(page.name === "browser");
  if (page.name === "browser" && !browserOpened) setBrowserOpened(true);

  // The DOM side of settings (cloak, font, scale, motion, glass, background):
  // once on mount and again on every change. Runs after Shell has mounted
  // #backdrop, which applyBackground paints into.
  useEffect(() => {
    applySettings(settings);
  }, [settings]);

  // Inside a one-file copy's frame the tab is the copy's page, so it is given
  // the title and icon (the cloak's included).
  useEffect(() => (inLoaderFrame() ? mirrorTitleToLoader() : undefined), []);

  // The click-triggered ad never fires on the games route or while a game is
  // on screen or being opened (the legacy games body classes), nor while the
  // movie player is up. Game launches are counted instead: every few opens
  // the ad. Every openGame runs inside a click, so the store notifies while
  // the gesture still allows a popup.
  useEffect(() => {
    const offClicks = installAds(() => {
      const ui = uiStore.get();
      return { gamesActive: parseRoute(location.hash).name === "games" || ui.gamesOpen || ui.gamePlayer !== null || ui.moviePlayer !== null };
    });
    let game = uiStore.get().gamePlayer;
    const offLaunches = uiStore.subscribe(() => {
      const next = uiStore.get().gamePlayer;
      if (next && next !== game) noteGameLaunch();
      game = next;
    });
    return () => {
      offClicks();
      offLaunches();
    };
  }, []);

  // Games live in the island's games sheet; there is no page, so an old
  // #/games link lands on home with the sheet open.
  useEffect(() => {
    if (route.name !== "games") return;
    // replace, so Back does not return to the redirecting link.
    location.replace(formatRoute({ name: "home" }));
    setGamesOpen(true);
  }, [route]);

  return (
    <>
      {/* The browser fills the window with its own chrome, so the island steps aside there. */}
      <Shell bare={page.name === "browser" || page.name === "chat"} pageKey={pageKey(page)} banner={<AnnounceBanner />}>
        {page.name === "home" || page.name === "games" ? (
          <Home />
        ) : page.name === "movies" ? (
          page.type && page.id ? (
            <MovieDetail key={`${page.type}:${page.id}`} type={page.type} id={page.id} />
          ) : (
            <MoviesPage />
          )
        ) : page.name === "manga" ? (
          page.source && page.id ? (
            page.chapter ? (
              <MangaReader key={`${page.source}:${page.id}:${page.chapter}`} source={page.source} id={page.id} chapter={page.chapter} />
            ) : (
              <MangaDetail key={`${page.source}:${page.id}`} source={page.source} id={page.id} />
            )
          ) : (
            <MangaPage source={page.source} />
          )
        ) : page.name === "music" ? (
          <MusicPage view={page.view} id={page.id} />
        ) : page.name === "chat" ? (
          <LazyBoundary what="chat">
            <Suspense fallback={null}>
              <ChatPage route={page} />
            </Suspense>
          </LazyBoundary>
        ) : null}
        {browserOpened && <BrowserPage hidden={page.name !== "browser"} />}
      </Shell>
      <GamePlayer />
      <MoviePlayer />
      <NowPlaying />
      <MusicToast />
      <WhatsNew />
      <RobloxGuide />
      {settings_.mounted && <SettingsDialog section={route.name === "settings" ? route.section : settingsSection} closing={settings_.closing} />}
    </>
  );
}
