# yayaya — Material 3 Lavender Anime Streaming

**yayaya** is a fast, clean, zero-build anime streaming web app built directly on [`m3svelte.js`](https://github.com/mightyhammerheadtree/m3svelte.js) (`m3-svelte` + Svelte 5 runtime) using the default **Material 3 Lavender** design system (`#6750A4` / `#D0BCFF`).

Every file in this repository is pure static HTML, CSS, and unbundled ES modules — no Node build step, no opaque framework monoliths, and completely location-independent so it runs identically at root (`/`) or under any subpath (`/watch/`, GitHub Pages, Cloudflare Pages, Netlify, Nginx, or `python3 -m http.server`).

## Architecture

| Path | Purpose |
| --- | --- |
| `index.html` | App shell, Material 3 Lavender theme boot script, Top App Bar, and adaptive layout |
| `404.html`, `_redirects` | Subpath-aware SPA deep-link fallback (`sessionStorage.yayaya_404_path`) |
| `assets/m3svelte.js` | Prebuilt `m3-svelte` + Svelte 5 runtime (`Button`, `NavCMLX`, `Dialog`, `Tabs`, `Chip`, `Switch`, `SelectOutlined`, `TextFieldOutlined`, `ConnectedButtons`, `Slider`, `Snackbar`, `LoadingIndicator`, …) |
| `assets/hls.min.js` | Local `hls.js` runtime lazy-loaded on demand for native `.m3u8` HLS streams |
| `assets/app/styles.css` | Material 3 Lavender light & dark `--m3c-*` tokens, responsive `NavCMLX` shell, cards, and custom player HUD |
| `assets/app/icons.js` | Inline 24×24 Material Symbols Iconify definitions for `m3svelte.js` |
| `assets/app/state.js` | Reactive Settings, Theme/Density controller, Watch History, Library, and AniList OAuth & username import |
| `assets/app/engine.js` | Client-side metadata (Kitsu + AniZip + TMDB ClearLogos), weekly schedule, multi-server stream resolver (`Bee`, `Cloud`, `ADP`, `Mega`, `Zoro`, `GG`), downloads, views, and Supabase episode threads |
| `assets/app/router.js` | Location-independent SPA History router with automatic base-path detection |
| `assets/app/ui.js` | Lifecycle-managed `m3svelte.js` component mounting scope, reusable anime cards, and modal `Dialog`s |
| `assets/app/player.js` | Native Material 3 HLS/MP4 video player (soft VTT subs, intro/outro skip timeline & auto-skip, quality selector, keyboard shortcuts) + sandboxed iframe controller |
| `assets/app/pages.js` | Home, Browse & Advanced Filters, Airing Schedule, Anime Details, Watch Room, Library, Watch History, and Settings views |
| `assets/app/main.js` | Bootstrapper, adaptive `NavCMLX` navigation, instant live search popover, and route dispatcher |
| `config/wisp.js`, `assets/wisp-net.js` | Automatic Wisp WebSocket fallback tunnel for resilient metadata and artwork loading |

## Running Locally

Serve the repository root with any static HTTP server:

```bash
npx serve -s . -l 3000
# or
python3 -m http.server 3000
```

Then open `http://localhost:3000`.
