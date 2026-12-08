# zoobra

**zoobra** is one streaming front-end for **anime**, **movies** and **TV shows** —
a single Material 3 app with two identities you can flip between at any time.

| Mode | Identity | Content |
|---|---|---|
| **Anime** | mint green accent, a very light four-leaf-clover motif | Kitsu/Jikan catalogue, simulcast schedule, multi-server episode playback |
| **Movies** | blood-orange accent with a burnt-orange secondary, film-strip texture | TMDB catalogue, trailers, streaming availability, cast & seasons |

Switch with the picture toggle in the header (or Settings → Appearance → Content mode).
The accent, nav, search scope and home page change with the mode; the app never reloads.

## Highlights

- **Material 3 throughout** — the shell and most of what is on screen is rendered by
  [`m3svelte.js`](https://github.com/mightyhammerheadtree/m3svelte.js): cards, buttons,
  tabs, chips, selects, switches, list items, dialogs, snackbars, text fields, progress.
- **Two layouts, remembered** — the first visit asks *Desktop* or *Mobile*; the choice is
  stored and can be changed any time in Settings → Appearance (Auto / Desktop / Mobile).
  Mobile gets a compact header, bottom navigation and thumb-sized rows.
- **Streaming-home layout** — immersive hero carousel, peeking rails with M3 arrows,
  numbered Top 10 row, continued watching, My List and genre chips (Hulu-inspired,
  plus a hero carousel, genre rows and a personal list).
- **One My List** for anime and cinema, stored locally.
- **Typed design system** — *Manrope* for display/headlines, *Nunito Sans* for body and
  M3 component text, both self-hosted (no Google Fonts request at runtime).
- **Resilient data** — Kitsu + Jikan + ani.zip for anime, TMDB (direct API and a mirror)
  for cinema, with local caches so pages still paint when a host is slow.

## Run it

Any static server with SPA fallback:

```
python3 -m http.server 3000        # http://localhost:3000/
```

`index.html` boots `assets/app/main.js`. No build step.

## Layout of the code

| Path | Purpose |
|---|---|
| `assets/app/main.js` | shell: mode switch, navs, instant search, onboarding, routing |
| `assets/app/theme.js` | mode/layout tokens, clover mark, mode artwork, document title |
| `assets/app/pages.js` | anime views (home, browse, schedule, detail, watch, history, settings) |
| `assets/app/cinema.js` | cinema views (home, browse, title, My List) |
| `assets/app/movies.js` | TMDB client, mapping, caching, failover |
| `assets/app/engine.js` | anime metadata, episodes, streams, schedule |
| `assets/app/ui.js` | M3 mount helpers, poster cards, rails, dialogs, toasts |
| `assets/app/styles.css` | tokens, shell, rails, cinema, mobile layout |

## Notes

- Cinema metadata uses TMDB's public API. Playback links point at each title's
  availability page (providers) and trailer; zoobra does not proxy video for movies.
- Anime playback uses the same multi-provider engine as before.
