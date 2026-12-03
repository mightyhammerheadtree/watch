# b-anime — Material 3 Dark Anime Streaming

**b-anime** is a fast, clean, zero-build anime streaming web app built directly on [`m3svelte.js`](https://github.com/mightyhammerheadtree/m3svelte.js) (`m3-svelte` + Svelte 5 runtime) using an always-dark, **desktop-first Material 3** design system: a pure-black AMOLED canvas, white ink and stepped greys, with no accent hue. Navigation is a single top app bar (brand · primary nav · search · actions) — no rail, drawer or bottom bar. Typography is **Noto Sans** (bundled variable font, zero network requests).

Every file in this repository is pure static HTML, CSS, and unbundled ES modules — no Node build step, no opaque framework monoliths, and completely location-independent so it runs identically at root (`/`) or under any subpath (`/watch/`, GitHub Pages, Cloudflare Pages, Netlify, Nginx, or `python3 -m http.server`).

## Architecture

| Path | Purpose |
| --- | --- |
| `index.html` | App shell with the desktop top app bar (brand, primary nav, instant search, notifications, maturity filter) |
| `404.html`, `_redirects` | Subpath-aware SPA deep-link fallback (`sessionStorage.b-anime_404_path`) |
| `assets/m3svelte.js` | Prebuilt `m3-svelte` + Svelte 5 runtime (`Button`, `Dialog`, `Chip`, `Switch`, `SelectOutlined`, `TextFieldOutlined`, `ConnectedButtons`, `Snackbar`, `LoadingIndicator`, …) |
| `assets/hls.min.js` | Local `hls.js` runtime lazy-loaded on demand for native `.m3u8` HLS streams |
| `assets/fonts/noto-sans-latin.woff2` | Bundled Noto Sans Variable (latin) — 36 KB, all weights 100–900 |
| `assets/app/styles.css` | Always-dark monochrome Material 3 `--m3c-*` tokens, desktop shell, shared tab system, cards, and player HUD |
| `assets/app/icons.js` | Inline 24×24 Material Symbols Iconify definitions for `m3svelte.js` |
| `assets/app/state.js` | Reactive Settings (incl. maturity rating + Wisp toggle), Watch History, and title/maturity helpers |
| `assets/app/engine.js` | Client-side metadata (Kitsu + AniZip + TMDB ClearLogos), weekly schedule, multi-server stream resolver (`Bee`, `Cloud`, `ADP`, `Mega`, `Zoro`, `GG`), downloads, views, and Supabase episode threads |
| `assets/app/router.js` | Location-independent SPA History router with automatic base-path detection |
| `assets/app/ui.js` | Lifecycle-managed `m3svelte.js` component mounting scope, reusable anime cards, and modal `Dialog`s |
| `assets/app/player.js` | Native Material 3 HLS/MP4 video player (soft VTT subs, intro/outro skip timeline & auto-skip, quality selector, keyboard shortcuts) + sandboxed iframe controller |
| `assets/app/pages.js` | Home, Browse & Advanced Filters, Airing Schedule, Anime Details, Watch Room, Watch History, Notifications, and Settings views |
| `assets/app/main.js` | Bootstrapper, top-bar navigation, instant live search popover, and route dispatcher |
| `config/wisp.js`, `assets/wisp-net.js` | Wisp WebSocket fallback tunnel (`wss://anura.pro/`, Wisp v2) for resilient metadata and artwork loading — toggleable in Settings |

## Features

- **Home** — rotating hero spotlight with HD transparent clear logos, Continue Watching, and one tabbed Discover shelf (Trending · Fresh Episodes · This Season · Top Rated · Upcoming)
- **Browse** — advanced filters (sort/format/status/season/year, genre chips) with the top-bar search driving queries
- **Schedule** — timezone-aware 7-day simulcast calendar with sub/dub filters
- **Anime details** — tabbed Episodes / Overview / Related / More Like This sections, searchable episode browser, maturity rating badge
- **Watch room** — custom native HLS/MP4 player (VTT subtitles, intro/outro markers + skip, quality/speed, PiP, keyboard shortcuts) plus iframe playback across 6 servers with automatic failover, sub/dub switching, downloads, Supabase comments with GIFs, timestamp seeking, and reactions
- **Maturity ratings** — every title shows its real TV/MPAA rating (TV-Y7 · TV-14 · TV-MA / PG · PG-13 · R); the header shield control (and Settings) caps visible content
- **Self-sufficient** — no accounts, no library sync; watch history lives in `localStorage`
- **Wisp fallback** — blocked requests are retried through `wss://anura.pro/` (BareMux + Libcurl, Wisp v2); toggle in Settings → Network

## Running Locally

Serve the repository root with any static HTTP server:

```bash
npx serve -s . -l 3000
# or
python3 -m http.server 3000
```

Then open `http://localhost:3000`.
