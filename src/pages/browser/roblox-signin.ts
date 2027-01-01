// Signing in to roblox.com in the browser with a pasted .ROBLOSECURITY cookie,
// for people who cannot (or would rather not) use the email one-time code.
// The cookie goes into the Scramjet controller's jar exactly as if roblox.com
// had set it: persisted (so /blox/ finds it too) and synced to open frames.
import { ensureEngine } from "./engine";
import { reload } from "./store";

const PREFIX = "_|WARNING:-DO-NOT-SHARE-THIS.";
const ROBLOX_URL = "https://www.roblox.com/";
const YEAR_SECONDS = 365 * 24 * 60 * 60;

type CookieEntry = { url: string; cookie: string };
type CookieController = {
  loadSavedCookies(force: boolean): Promise<void>;
  applyCookieSyncEntries(entries: CookieEntry[]): void;
  persistCookies(): Promise<void>;
  propagateCookieSync(entries: CookieEntry[]): Promise<void>;
};

/** The cookie value from what people paste: the bare value, `name=value`, quoted, or with a trailing `;`. */
export function parseSessionCookie(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/^\.ROBLOSECURITY\s*=\s*/i, "")
    .replace(/;\s*$/, "")
    .replace(/^"(.*)"$/, "$1")
    .trim();
  return value.startsWith(PREFIX) && !/[\s;,"]/.test(value) ? value : null;
}

/** Puts the session in the proxy's cookie jar and reloads the active tab. Returns an error to show, or null. */
export async function signInWithCookie(raw: string): Promise<string | null> {
  const value = parseSessionCookie(raw);
  if (!value) return `That isn't a .ROBLOSECURITY value. It starts with ${PREFIX}`;
  let controller: CookieController;
  try {
    // A roblox.com tab always runs on Scramjet 2 (openRoblox), whose jar this is.
    controller = (await ensureEngine({ extensions: false, modern: true })).controller as CookieController;
  } catch (error) {
    return `The proxy didn't start: ${error instanceof Error ? error.message : String(error)}`;
  }
  const entries = [
    {
      url: ROBLOX_URL,
      cookie: `.ROBLOSECURITY=${value}; Domain=.roblox.com; Path=/; Max-Age=${YEAR_SECONDS}; Secure; HttpOnly; SameSite=Lax`,
    },
  ];
  // Same steps the controller takes for a cookie a page sets: catch up with
  // other windows, apply, save, then tell the running frames.
  await controller.loadSavedCookies(true);
  controller.applyCookieSyncEntries(entries);
  await controller.persistCookies();
  await controller.propagateCookieSync(entries);
  reload();
  return null;
}
