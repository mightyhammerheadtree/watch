# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Students on school-managed devices, mostly Chromebooks and school laptops, using breeze between classes or during them. Sessions are short and frequent, and are interrupted when a teacher walks past. They need to reach the thing they came for fast and to hide it instantly.

## Product Purpose

breeze is a private web shell that puts everything a student wants on a filtered network in one tab: a proxied browser with real tabs and extensions, a library of 179 HTML5 games plus remote webports, movies and TV streaming, and a manga reader. Success means a student opens breeze, gets to a game, show, chapter or site in one or two actions, and never needs another site.

## Positioning

Everything in one place, fast and no-nonsense, personal, and stealthy. Other proxy sites offer a search box with a few extras. breeze is a complete place to spend a free period. It hides itself (tab cloaking, about:blank or blob launch, a panic key, disguise-text glyph swapping, a fake "Gradewell" gradebook splash), and it can be made the student's own (backgrounds, accent colours, glass, fonts, interface size).

## Operating Context

- It runs inside a school browser, often on small Chromebook screens (1366×768 is common) with trackpads.
- It is frequently opened inside an about:blank or blob launcher iframe, and the tab title and favicon are cloaked.
- The panic key must work from anywhere, including inside proxied pages and games.
- It is used in class, where the screen may be glanced at by others.

## Capabilities and Constraints

- Sections: Home (web search and shortcuts), Games (local library plus webports, with direct play and download as HTML), Movies & TV (TMDB metadata, HLS player), Manga (MangaDex and MangaPill sources, reader), Music (Monochrome tracks catalogue proxied by the server, lossless playback, playlists and liked songs in localStorage, synced lyrics, a player in the island), Browser (Scramjet proxy, tabs, uBlock Origin Lite via Sapphire), Settings (Account: username/password profile and cloud saves; General, Appearance, Cloaking, Panic, Proxy, Credits), What's new (announcements and a banner).
- Fixed URLs that the proxy depends on: `sw.js`, `scramjet/`, `controller/`, `assets/vendor/*.mjs`, `assets/extensions/`.
- Must also ship as an SVG/XHTML CDN build (`build:svg`), so markup must be XML-serializable and paths relative.
- Existing user settings live in localStorage `breeze_settings` and must keep working.
- The frontend is being ported to React + TypeScript (Vite).

## Brand Commitments

- Name: "breeze", always lowercase. Favicon mark: `assets/img/fav.webp`.
- Icon set: Discord's own icons (filled), served from `assets/icons/discord/sprite.svg`. Binding.
- Dark-first. A light appearance option exists, but dark is the identity.
- Simple and uncluttered.
- Must not resemble lyra.zip: no black page with a wordmark pill and round corner icon buttons, a centred pill search and a tile row.
- Must not read as a dashboard or SaaS tool, and must not be a heavy gimmick or theme that gets in the way.
- Discord community: https://discord.gg/6VDYQNR6fW. Built by x8rr.
- Standing preference (2026-10-19): convention played straight at full craft, with no concept-driven or themed worlds (the user rejected manga, console, streaming-wall and wayfinding directions as "performative"). The craft bar is set by peer proxy shells the user named: cherrion.top, lucideon.top, opium.best and truffled.lol, which are browser-first shells with restrained dark grounds, one accent and crisp type. lyra.zip is named only as the look to move away from.

## Evidence on Hand

- Game cover art for every local game: `assets/img/games/*.png` (179 entries in `assets/json/games.json`).
- Movie and TV posters and backdrops via TMDB at runtime. Manga covers via MangaDex and MangaPill at runtime.
- Release notes: `assets/json/announcements.json`.
- There are no user counts, testimonials or usage metrics, and none should be invented.

## Product Principles

1. One or two actions to anything: the thing you came for is never more than a click from where you land.
2. Hide in a heartbeat: stealth features are first-class and must never be slowed down by the interface.
3. The content is the colour: covers, posters and art carry the visuals, and the chrome stays quiet.
4. Yours, not ours: personalisation is a core feature, so the system must look good under any accent, background, glass setting and font.
5. Simple over clever: nothing decorative may cost a student speed or attention.
