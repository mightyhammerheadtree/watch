// The announcements as the app uses them: the data, what is unseen, the
// banner's visibility and the one-time auto-open of What's new.
import { useEffect } from "react";
import { AUTO_OPEN_DELAY, announcementsSuppressed, shouldAutoOpen, unseenEntries, type AnnounceEntry, type Announcements } from "../lib/announcements";
import {
  currentAnnouncements,
  dismissAnnouncementBanner,
  isFirstVisitNow,
  loadAnnouncements,
  markWhatsNewSeen,
  useAnnouncementsData,
  useDismissedBannerId,
  useSeenId,
} from "../stores/announcements";
import { setWhatsNew, uiStore, useUi } from "../stores/ui";
import { pageRouteOf, parseRoute, useRoute } from "./router";

export type UseAnnouncements = {
  data: Announcements | null;
  unseen: AnnounceEntry[];
  markSeen(): void;
  bannerVisible: boolean;
  dismissBanner(): void;
};

export function useAnnouncements(): UseAnnouncements {
  const data = useAnnouncementsData();
  const seen = useSeenId();
  const dismissed = useDismissedBannerId();
  // Settings is a dialog over the page, so the page behind it decides.
  const routeName = pageRouteOf(useRoute()).name;
  const gamePlayer = useUi((state) => state.gamePlayer !== null);
  const moviePlayer = useUi((state) => state.moviePlayer !== null);
  const gamesOpen = useUi((state) => state.gamesOpen);

  const banner = data?.banner ?? null;
  const suppressed = announcementsSuppressed({ routeName, gamePlayer, moviePlayer, gamesOpen });
  return {
    data,
    unseen: data ? unseenEntries(data.entries, seen) : [],
    markSeen: markWhatsNewSeen,
    bannerVisible: Boolean(banner) && dismissed !== banner?.id && !suppressed,
    dismissBanner: dismissAnnouncementBanner,
  };
}

/**
 * A returning visitor with something unseen gets What's new opened for them,
 * once, after the launch screen. If the browser or a player is up when the
 * time comes it stays closed (the bell and its dot are still there).
 */
export function useWhatsNewAutoOpen(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    void loadAnnouncements().then(() => {
      if (!live || !shouldAutoOpen({ ...pending(), firstVisit: isFirstVisitNow() })) return;
      timer = setTimeout(() => {
        // Looked at again now: they may have opened it themselves, or gone to the browser.
        if (shouldAutoOpen({ ...pending(), firstVisit: isFirstVisitNow() })) setWhatsNew(true);
      }, AUTO_OPEN_DELAY);
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
}

function pending(): { unseen: number; suppressed: boolean } {
  const ui = uiStore.get();
  return {
    unseen: currentAnnouncements().unseen.length,
    suppressed: announcementsSuppressed({
      routeName: pageRouteOf(parseRoute(location.hash)).name,
      gamePlayer: ui.gamePlayer !== null,
      moviePlayer: ui.moviePlayer !== null,
      gamesOpen: ui.gamesOpen,
    }),
  };
}
