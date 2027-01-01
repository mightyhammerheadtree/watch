// Roblox never runs inside the app: the engine needs a cross-origin isolated
// top-level page. Served by our own server it is the API server's /blox/
// (server/blox.ts). The CDN build (scripts/build-svg.mjs) ships its own copy
// next to the app instead (config().blox), so playing never navigates to the
// API host, which a filter may block as a page while still letting the app
// reach it in the background. That copy fetches the engine from `api`.
// Either way the page is handed the place (and server) to join and the Wisp
// server the rest of the app uses.
import { resolveWispServer } from "./browser-url";

export function bloxUrl(
  location: { protocol: string; hostname: string; host: string; href: string },
  api: string,
  wispOverride: unknown,
  wispConfigured: unknown,
  launch: { placeId: string; serverId?: string },
  /** The CDN build's own copy of the host page (config().blox), resolved. */
  local?: string,
): string {
  const url = local ? new URL(local) : new URL(`${api}/blox/`, location.href);
  url.searchParams.set("placeId", launch.placeId);
  if (launch.serverId) url.searchParams.set("gameInstanceId", launch.serverId);
  url.searchParams.set("wisp", resolveWispServer(location, wispOverride, wispConfigured));
  if (local) url.searchParams.set("api", new URL(api || "/", location.href).origin);
  return url.href;
}
