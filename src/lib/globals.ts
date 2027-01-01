// Typed access to the classic head scripts (assets/js/b.config.js, b.appearance.js, b.glyphs.js),
// which must run before first paint and therefore stay outside the bundle.
export interface BreezeConfig {
  api: string;
  wisp: string;
  pool?: { api: string; wisp: string }[];
  /**
   * Static deployment (assets/js/b.config.js sets it when no backend api/pool
   * is configured): there is no Breeze server behind this page, so /api calls
   * are answered in the browser (src/lib/static-api.ts), accounts are local,
   * chat and the Roblox web player stay off, and the proxy uses the public
   * Wisp servers in `wispPool` and/or Pulsar instead of a same-origin /wind/.
   */
  static?: boolean;
  /** Static build only: public Wisp websocket endpoints to try, in order. */
  wispPool?: string[];
  /** Static build only: the default Pulsar tunnel server. */
  pulsar?: { host: string; port: number };
  /** The pool index Settings pinned, or -1 for auto. */
  server?: number;
  /** CDN build only: the app's own copy of the Roblox host page, relative to the document. */
  blox?: string;
  /** CDN build of a loader mirror only: the loader worker's file name (src/lib/loader.ts). */
  loader?: string;
  cdn?: (path: string) => string | null;
  ready: Promise<void>;
}
export interface BreezeAppearance { sync(): void }
export interface BreezeGlyphs {
  enable(): void;
  disable(): void;
  set(on: boolean): void;
  isEnabled(): boolean;
  fontFamily: string;
  swap(text: string): string;
  unswap(text: string): string;
}

declare global {
  interface Window {
    breezeConfig?: BreezeConfig;
    breezeApi?: (path: string) => string;
    /**
     * Registered by installStaticApi() (src/lib/static-api.ts) on a static
     * deployment; assets/js/b.config.js routes /api fetches to it. Absent on a
     * server-backed deployment (and in tests), where /api really is fetched.
     */
    __breezeStaticApi?: (
      path: string,
      init?: RequestInit,
    ) => Promise<Response | null>;
    breezeAppearance?: BreezeAppearance;
    breezeGlyphs?: BreezeGlyphs;
    $scramjet?: any;
    $scramjetController?: any;
  }
}

export const config = (): BreezeConfig =>
  window.breezeConfig ?? { api: "", wisp: "", ready: Promise.resolve() };
export const breezeApi = (path: string): string => (window.breezeApi ? window.breezeApi(path) : path.replace(/^\//, ""));
export const appearance = () => window.breezeAppearance;
export const glyphs = () => window.breezeGlyphs;
