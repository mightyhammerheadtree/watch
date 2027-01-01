# breeze — static fork

A static, backend-free fork of [copilotingit/breeze](https://github.com/copilotingit/breeze).
There is **no hosted server**: `npm run build` emits plain files in `dist/`
that any static host (GitHub Pages, Netlify, S3, a school file server…) can
serve as-is.

- Everything the hosted build got from its Bun server — manga, movies, music,
  accounts, error reporting — is answered **in the browser**
  (`src/lib/static-api.ts`, routed by `assets/js/b.config.js`).
- Upstream requests ride the **static network chain**
  (`src/lib/static-net.ts`): direct → public **Wisp** relays → Wisp over
  **Pulsar** → Pulsar. Settings → Proxy → Network picks the mode (`auto`
  probes Wisp and falls back to Pulsar), and the browser proxy engine uses
  the same chain (`src/pages/browser/static-transport.ts`).
- The previous app that lived in this repository is preserved under
  [`old source/`](old%20source/) — it's where the Pulsar tunnel, the Wisp
  carrier and the patched libcurl came from.

## Run it

```sh
npm install
npm run dev        # vite dev server on :5173 (the in-browser API answers /api)
npm run build      # production build → dist/ (posts obfuscated + nonce-renamed, like upstream)
npm run preview    # serve dist/ locally
npm test           # typecheck is separate: npm run typecheck
npm run check      # typecheck + unit + node tests
```

Serve `dist/` over HTTPS (service workers need it, except on `localhost`).
The `deploy-pages.yml` workflow builds and publishes to GitHub Pages.

## Settings worth knowing

Settings → Proxy:

- **Network** — `auto` (direct, then Wisp, then Wisp-over-Pulsar, then
  Pulsar), `wisp`, `wisp-pulsar`, or `pulsar` only.
- **Wisp server** — blank uses the built-in public pool
  (`wss://anura.pro/`, `wss://truffled.lol/wisp/`, and the `mathematics.*`
  relays from upstream's `backends.json`). **Transport** picks Epoxy/libcurl
  for plain Wisp.
- **Pulsar server** — blank uses the public server `216.250.119.217:4393`;
  enter `host` or `host:port` for your own. Pulsar carries the browser proxy
  and the data APIs over a WebRTC tunnel with no websocket relay in between.
- **TMDB API key** — Movies needs *your* TMDB v3 key (the hosted build kept
  one server-side; a static page can't). Get one free at
  https://www.themoviedb.org/settings/api and paste it here. Without it the
  catalogue still browses, but stream lookups can't identify titles.

Switching network settings reloads the page to apply — the proxy transport
is built once per page load, same as upstream's Wisp server setting.

## What's different from upstream breeze

| Hosted upstream | This static fork |
| --- | --- |
| Bun `server.ts` (+ Docker movies service) for `/api/*` | In-browser API (`src/lib/static-api.ts`) over Wisp/Pulsar |
| Same-origin `/wind/` Wisp, or a backend pool in `backends.json` | Public Wisp pool in `assets/js/b.config.js` / `DEFAULT_WISP_SERVERS`, Pulsar fallback |
| SQLite accounts, cross-device saves | Device-local accounts + saves in `localStorage` (`breeze_static_*`) |
| Chat + LiveKit voice gateway | Removed — the chat page explains why |
| Roblox `/blox/` engine host page | Plugin off statically; play on roblox.com in a tab instead |
| Local games from `vendor/games` (not in this repo) | Webports (wasm.rip) through the proxy; local entries have no files to serve |
| Scramjet needs its service worker (blocked/none → dead browser) | SW-free rewriting engine (`src/pages/browser/rewrite.ts`, nano-inspired): pages served as blob documents with fetch/XHR/WebSocket bridged to the parent — automatic fallback whenever the worker can't register or boot |
| Ads in proxied pages handled by uBlock alone | Blocked by default on every surface: shared blocklist (`src/lib/adblock.ts`) enforced in the Scramjet fetch layer, the rewriting engine (rewrite-time stripping + parent bridge + in-frame scrubber), and popup handling. Settings > Proxy > Block ads. (The legacy 1.1.0 engine has no blocking hooks.) |
| Stream scraping in a locked-down Docker service (`x8rr/movies`) | The fetch-only extractors ported in-browser (`src/lib/movies-providers/`); VM-sandbox extractors (CineSrc, VidFast, Hexa, VidLink, XPass) are skipped |
| `TMDB_API_KEY`, `LIVEKIT_*`, … server env | Settings fields only; nothing secret lives in the build |

Movie playback goes through the in-browser `/api/movies/proxy` (HLS playlist
rewriting, subtitle gunzip/re-decode, range requests), exactly like the
hosted route — but every byte is fetched through the Wisp/Pulsar chain
instead of a server.

## Layout

- `src/lib/static-net.ts` — the fetch chain + libcurl/Pulsar configuration
- `src/lib/pulsar.ts`, `src/lib/wisp-carrier.ts` — Pulsar tunnel + the
  EventTarget websocket libcurl's Wisp stack rides over it
- `src/lib/static-server/` — upstream's manga/music route modules, verbatim,
  fed an injected fetch so shapes match the hosted build
- `src/lib/movies-providers/` — ported stream extractors + TMDB client
- `src/lib/static-api.ts` — routing, movies, device-local accounts, media rewriting
- `src/pages/browser/static-transport.ts` — Scramjet transport selection (Wisp / Wisp-over-Pulsar / Pulsar)
- `assets/vendor/libcurl-transport.mjs` — patched with a Wisp websocket
  factory hook (`setWebSocketFactory`) + `libcurl` export; the patch is
  marked "Static-build patch" in the file
- `docs/UPSTREAM-README.md` — upstream's README, kept for reference

## Credit

Breeze itself is by its upstream authors (see `docs/UPSTREAM-README.md` and
`docs/superpowers/`). Stream providers come from `x8rr/movies` /
`movie-web-rip` provider code, ported here. This fork is not affiliated with
either.
