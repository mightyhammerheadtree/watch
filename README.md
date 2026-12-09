# b-anime

**b-anime** is a focused anime search and playback app. The interface is intentionally reduced to one responsive workspace: search, browse by anime genre, open a title, and watch.

## Interface

- The top bar contains only **Search**, **Upload**, and **Download**.
- Search results fill the main area; there are no home-feed, discovery, schedule, history, settings, or cinema sections.
- Anime detail pages present artwork and a clear logo when available, release year, airing status, display-only age rating, season count, synopsis, genres, episodes, related anime, and recommendations. Scores and episode totals are not shown.
- Player preferences live beside the player: audio, server, autoplay, auto-next, auto-skip, ambient artwork, and history recording.
- The UI uses m3svelte Material 3 controls and responsive CSS with regular browser-supported layout primitives.

## Watch history transfer

Progress is saved locally at minute precision; repeated player updates within the same minute do not write another history record. A history file is a small UTF-8 tab-separated text file:

```text
B-ANIME-HISTORY	1
id	episode	minute	server
21	1022	21	bee
```

Each row represents the most recently watched episode for one anime. The server field is the provider ID (`bee`, `kissa`, `animegg`, `mega`, or `zoro`). Uploading a file merges its entries into local history. When that show is resumed, b-anime opens the saved episode at the saved minute and selects its saved provider.

## Run it

Serve the repository with any static web server that falls back to `index.html` for SPA routes:

```sh
python3 -m http.server 3000
```

There is no build step. The app uses Kitsu and ani.zip for anime metadata and episode streams; all application assets are served locally.

## Code map

| File | Responsibility |
|---|---|
| `assets/app/main.js` | Search header, history import/export, route dispatch |
| `assets/app/pages.js` | Search, anime detail, and watch pages |
| `assets/app/engine.js` | Anime catalogue, metadata, logos, episodes, and stream resolution |
| `assets/app/player.js` | Native and sandboxed playback, minute-based progress updates |
| `assets/app/state.js` | Playback preferences, display-only ratings, local watch history |
| `assets/app/ui.js` | m3svelte mounts, cards, dialogs, and notifications |
| `assets/app/styles.css` | Material 3 theme, responsive workspace, detail and player styles |
