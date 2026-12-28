# b-anime

**b-anime** is a focused anime search and playback app. The interface is intentionally reduced to one responsive workspace: search, browse by anime genre, open a title, and watch.

## Interface

- The compact top bar provides **Search**, history **Upload/Download**, and a **Settings** drawer, following the Read-style shell.
- Search results fill the main area; there are no home-feed, discovery, schedule, or cinema sections.
- Settings expose automatic/direct/Pulsar/Wisp networking and the saved preferred playback server.
- Anime detail pages present artwork and a clear logo when available, release year, airing status, display-only age rating, season count, synopsis, genres, episodes, related anime, and recommendations. Scores and episode totals are not shown.
- Player preferences live beside the player: audio, server, autoplay, auto-next, auto-skip, ambient artwork, and history recording.
- The UI uses m3svelte Material 3 controls and responsive CSS with regular browser-supported layout primitives.

## Watch history transfer

Progress is saved locally at minute precision; repeated player updates within the same minute do not write another history record. A history file is a small UTF-8 tab-separated text file:

```text
B-ANIME-HISTORY	1
id	episode	minute	server
21	1022	21	reanime
```

Each row represents the most recently watched episode for one anime. The server field is the provider ID (for example, `reanime`, `strmcx`, `animegg`, `mega`, or `zoro`). Uploading a file merges its entries into local history. Older `bee` and `kissa` values migrate to `reanime` and `mkissa`. When that show is resumed, b-anime opens the saved episode at the saved minute and selects its saved provider.

## Playback sources and networking

The server picker now includes Reanime, StreamCX, AniPM Beta, AniPM, Aniyan, AnimeGG, PirateX, Shiro/Roo, AniKoto, TryEmbed, MKissa, MegaPlay, and Zoro. The Animetsu API resolvers use AniList IDs; API stream URLs are wrapped with the provided `/proxy` endpoint and Animetsu referrer/origin parameters. Shiro, TryEmbed, MegaPlay, and Zoro use their listed API or embed formats. Upstream availability and response formats can change; successful source resolution is not guaranteed.

The supplied notes only gave FlixCloud's home page and an incomplete ADP `/e/...` path, so those two are not exposed as episode servers rather than opening a non-player page or guessing an ID format. Automatic network requests try browser-direct, then WISP, then WISP carried over Pulsar, and finally Pulsar directly. Direct-first requests depend on the target's CORS policy; the network layer reports attempted routes when all options fail.

## Run it

Serve the repository with any static web server that falls back to `index.html` for SPA routes:

```sh
python3 -m http.server 3000
```

There is no build step. Anime catalogue and metadata requests use the same automatic direct → WISP → WISP-over-Pulsar → Pulsar fallback chain. Failed poster/image requests also retry through the configured network backends. Relay availability, CORS policy, and upstream provider behavior can still prevent a request from succeeding.

Hls.js playlist, segment, and key requests use the app's direct/WISP/WISP-over-Pulsar/Pulsar fallback chain where MSE is supported. Proxied MP4s are attempted through that layer with a 180 MiB memory cap; if the relay fails or the file is larger, playback falls back to the browser's progressive/range media loader against the Animetsu proxy so startup and seeking are not blocked by downloading the whole file. Native HLS on browsers without MSE and third-party player iframes still make their own browser requests; parent-page tunnels do not automatically proxy those requests. Third-party player iframes are intentionally unsandboxed to avoid breaking provider playback; use the external-player link if the source refuses to frame. This trades isolation for compatibility, so only use trusted provider URLs.

Run the focused networking and stream parsing checks with `node --test tests/*.test.mjs`. They cover direct-first route order (including WISP-over-Pulsar), proxy-wrapped HLS detection, MIME metadata, embed recognition, and guarding binary HLS segments advertised as `text/plain`.

## Code map

| File | Responsibility |
|---|---|
| `assets/app/main.js` | Search header, history import/export, route dispatch |
| `assets/app/pages.js` | Search, anime detail, and watch pages |
| `assets/app/engine.js` | Anime catalogue, metadata, logos, episodes, and stream resolution |
| `assets/app/net.js` | Direct/WISP/WISP-over-Pulsar/Pulsar request fallback, image transport, and settings |
| `assets/app/pulsar.js` | WebRTC DataChannel client for Pulsar transport |
| `assets/app/vendor/` | Bundled libcurl.js module and WASM used by tunnel transports |
| `assets/app/player.js` | Native playback and unsandboxed provider embeds, minute-based progress updates |
| `assets/app/state.js` | Network/playback preferences, display-only ratings, local watch history |
| `assets/app/ui.js` | m3svelte mounts, cards, dialogs, and notifications |
| `assets/app/styles.css` | Material 3 theme, responsive workspace, detail and player styles |
