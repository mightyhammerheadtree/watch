// Click-triggered ad. Opens the ad link in a new tab on a user click, at most
// once per cooldown. Never fires on clicks while games are on screen or being
// opened; instead every AD_GAME_LAUNCHES-th game launch opens it.
// Ported from assets/js/b.ads.js.

export const AD_URL = "https://araplhn.org/4/9c92806d97aa9f1b40d3259d4111d740";
export const AD_COOLDOWN_MS = 1 * 60 * 1000;
export const AD_STORAGE_KEY = "breeze.ads.last";
export const AD_GAME_LAUNCHES = 5;
export const AD_LAUNCHES_KEY = "breeze.ads.launches";

// The click itself is on the button that opens the games UI, or inside it (the
// legacy [data-open-games] / games page): the island's games button, its
// sheet, and the places that start a game (jump back in, a game search result).
const GAMES_TARGETS = '[data-island-key="games"], #games-sheet, [data-widget="recent"], [data-result-kind="game"]';

export function shouldShowAd(input: { now: number; last: number; gamesActive: boolean; intervalMs: number }): boolean {
  if (input.gamesActive) return false;
  return input.now - input.last >= input.intervalMs;
}

// Blocked storage: the cooldown does not persist (as before), and launches
// count in memory for the visit.
let launchesInMemory = 0;

function readNumber(key: string): number | null {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return null;
  }
}

function writeNumber(key: string, value: number): boolean {
  try {
    localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

// gtag is the Google tag's stub in index.html (it queues even when gtag.js is blocked); absent in tests.
declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Opens the ad and reports an `ad_open` event to Google Analytics. There is
 * one Smartlink, so Adsterra cannot split earnings by domain; GA's Hostname
 * dimension on this event can. `cloaked` is true inside the about:blank/blob
 * launcher.
 */
function openAd(trigger: "click" | "game"): void {
  writeNumber(AD_STORAGE_KEY, Date.now());
  window.open(AD_URL, "_blank", "noopener,noreferrer");
  window.gtag?.("event", "ad_open", { trigger, cloaked: window.top !== window });
}

/**
 * Counts a game launch. Every AD_GAME_LAUNCHES-th launch opens the ad, unless
 * one opened within the cooldown or the launch did not come from a user
 * gesture (the popup would be blocked); then the next launch tries again.
 * Must run synchronously inside the launching click.
 */
export function noteGameLaunch(): void {
  const counted = (readNumber(AD_LAUNCHES_KEY) ?? launchesInMemory) + 1;
  const activated = navigator.userActivation?.isActive ?? true;
  const due = counted >= AD_GAME_LAUNCHES && activated && Date.now() - (readNumber(AD_STORAGE_KEY) ?? 0) >= AD_COOLDOWN_MS;
  const launches = due ? 0 : counted;
  if (!writeNumber(AD_LAUNCHES_KEY, launches)) launchesInMemory = launches;
  if (due) openAd("game");
}

/**
 * `getState().gamesActive` is true on the games route or while the game
 * player or the games sheet is open (the legacy body classes). Returns the
 * function that removes the listener.
 */
export function installAds(getState: () => { gamesActive: boolean }): () => void {
  function onClick(event: MouseEvent) {
    if (!event.isTrusted) return;
    const target = event.target instanceof Element ? event.target : null;
    const gamesActive = getState().gamesActive || Boolean(target?.closest(GAMES_TARGETS));
    if (!shouldShowAd({ now: Date.now(), last: readNumber(AD_STORAGE_KEY) ?? 0, gamesActive, intervalMs: AD_COOLDOWN_MS })) return;
    openAd("click");
  }
  // Capture phase so we see the click before handlers close or open a game.
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
