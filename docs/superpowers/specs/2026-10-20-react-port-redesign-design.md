# React Port and Rail Redesign

## Summary

breeze's frontend moves from 16 classic `b.*.js` scripts and a hand-written
`index.html` to a Vite + React + TypeScript app, and gets a new interface built
around a VAPOR-style rail. The rail is a 64px icon rail that expands over the
page on hover, focus or click, and drills into nested panels. The visual
language stays restrained: one tinted dark ground, one user accent, Figtree,
and the Hugeicons sprite. No themed concept, no ornament.

The port and the redesign ship together. Porting the old look first would mean
writing every component's CSS twice. The old `b.*.js` UI modules are deleted
once their React replacements land. Behaviour (proxy, cloaking, panic,
settings storage, announcements, ads, CDN/SVG build) is preserved.

Product truth lives in `PRODUCT.md`. The design direction was chosen with the
user after rejecting concept-driven directions. The reference bar is
cherrion.top, lucideon.top, opium.best and truffled.lol; the rail interaction
is inspired by gitlab.com/technonyte00/VAPOR. It must not resemble lyra.zip.

## Goals

- One React + TypeScript app (Vite 8, React 19, TypeScript 7) for every
  surface: shell, home, games, movies & TV, manga, browser, settings, what's
  new, announcement banner, game player, movie player.
- The rail: collapsed icon rail, expanding overlay with scrim, a nested Games
  panel with filter, favourites and recents, and quick actions.
- Existing users keep their settings (`breeze_settings`), browser collapse
  state, announcements state, movie/manga source choices and background image.
- `npm run build` still produces `dist/` for PM2, and `npm run build:svg` still
  produces the CDN/SVG build.
- `npm run check` stays the single verification command.

## Non-goals

- Server changes beyond what the dev setup needs. `server.ts`, `server/*` and
  the API are untouched.
- Proxy engine changes. Scramjet, the controller, `sw.js`, epoxy, Sapphire and
  the bundled extensions keep their files and URLs.
- New content sources or features beyond favourites, recents and the pinned
  rail option.
- A light-mode redesign beyond keeping the existing Light/System appearance
  working with the new tokens.

## Architecture

### Layout of the repo

```
index.html              Vite entry: head boot scripts, launch screen, #root
src/
  main.tsx              boots React after the head scripts have run
  app/                  App, router, shell layout, providers
  rail/                 Rail, panels, quick actions
  pages/                home, games, movies, manga, browser, settings
  overlays/             what's new, announcement banner, game player, movie player
  ui/                   Icon, Button, Select (dropdown), Switch, Segmented, Dialog, TextField, Range
  lib/                  pure TS: settings model, browser url, announcements,
                        games data, extensions, favourites/recents, glyph helpers
  stores/               settings, favourites, recents, browser tabs (external stores)
  styles/               tokens.css, base.css (global), one .css per component
assets/                 static, served as-is (img, icons, fonts, json, vendor,
                        extensions, css/colors)
assets/js/              only the classic head scripts remain (see Boot)
scramjet/ controller/ sw.js   unchanged, fixed URLs
```

Component CSS is plain CSS co-located with each component and imported from the
component file. Class names are component-prefixed (`rail-item`,
`games-card`). No CSS framework and no CSS-in-JS.

### Boot

These classic scripts stay in `<head>`, unchanged, because they have to run
before first paint or before any other code:

- `b.config.js` patches `fetch`, XHR and beacon for the CDN build.
- `b.update.js` handles SVG-build auto-update.
- `b.appearance.js` sets `data-appearance` and the accent before paint.
- `b.glyphs.js` does disguise-text glyph swapping, observing the whole document.
- `b.monitor.js` beacons client errors.

The React code reaches them through typed wrappers in `src/lib/globals.ts`
(`window.breezeConfig`, `breezeAppearance`, `breezeGlyphs`, `breezeApi`).
`b.logs.js` is dropped and its single `typeof log` use removed. The scramjet
and controller classic scripts stay ahead of the bundle because they define
`$scramjet` and `$scramjetController`.

The fake "Gradewell" launch screen stays as static markup in `index.html` with
its dismiss script, so it paints before the bundle loads.

Glyph swapping mutates text nodes in place, so it coexists with React. Rule:
React code never reads text back from the DOM (`textContent`, `placeholder`,
`document.title`); it reads state. Elements whose text must stay literal carry
`data-glyphs="off"`.

### Routing

Hash routes with a small in-house router (`useRoute()`, `navigate()`):
`#/` home, `#/games`, `#/movies`, `#/movies/:type/:id`, `#/manga`,
`#/manga/:source/:id`, `#/manga/:source/:id/:chapter`, `#/browser`,
`#/settings/:section`. Hash routing works at the server root, inside the
about:blank/blob launcher iframe, and at a deep CDN path (`…/index.svg`), which
path routing would break. Back and forward work across sections. A page keeps
its state while it is open; leaving a page unmounts it, except the browser,
which stays mounted (hidden) so its tabs and iframes survive navigation.

### State

- **Settings:** `src/lib/settings.ts` is the TS port of `b.settings.data.js`,
  with its tests. `stores/settings.ts` is an external store over
  `localStorage.breeze_settings`, used via `useSyncExternalStore`. The format
  is unchanged. `applySettings()` runs as an effect and does what
  `b.settings.js apply()` did: cloak title and icon, appearance, accent link,
  font, UI scale, `no-motion`/`glass` classes, glyphs and background.
- **Favourites and recents:** new. `breeze_favorites` holds game ids. `breeze_recent`
  holds the last 12 opened items, each `{kind: "game"|"movie"|"tv"|"manga", id, title, image}`.
- **Browser tabs:** a store owned by the browser engine (below).

### The rail

- Collapsed and open geometry: see **Visual system** (revised). Collapsed is a 44px floating panel and open is 248px.
  It shows the logo, the section icons (home, games, movies & tv, manga, browser), a divider and up to
  5 favourite games as round covers, with the quick actions at the bottom.
- Open: it opens on pointer hover (after an 80ms intent delay), on
  keyboard focus inside the rail, or on a click on the rail background or the
  mark. It closes on pointer leave (after 200ms), on Escape, or after a choice is
  made. Over the page it draws a scrim (`rgba(5,6,8,.55)` + 6px backdrop blur;
  no blur when Glass is off and motion is reduced). Labels fade in.
- **Pinned** (new setting `railPinned`, default off): the rail is open
  permanently, the page shifts right instead of being covered, and there is no
  scrim.
- Main panel:
  - Section rows: icon + label, an active pill, and the accent on the active
    icon.
  - Games shows a chevron and drills in. Browser shows "N tabs" when tabs are
    open.
  - "Favourites" lists the favourite games with their cover images.
- Games panel (slides in from the right; the main panel slides out left):
  - Back, then a filter input focused on entry ("Filter 165 games").
  - Favourites first, then recents, then the alphabetical list.
  - Hovering a row shows a heart toggle, and the list fades out at its bottom
    edge.
  - Long lists are windowed: only visible rows render.
  - Clicking a game opens the game player.
- Quick actions: discord, what's new (with an unread dot) and settings. They are stacked icons when collapsed and three equal pills when open (per v5; the Appearance shortcut was dropped).
- Brand row: the scroll mark and "breeze" (no version, per v5).
- Narrow screens (< 720px): the rail is hidden. A 52px top bar shows the mark
  and a menu button that opens the rail as a drawer.
- Keyboard: `[`/`]` go back and forward between panels, arrow keys move between
  rows, and Enter activates. The panic key always wins.

### Pages

- **Home:** centred mark + "breeze" wordmark, a 600px search field (with the
  random placeholder lines from `b.index.js`), and the four existing shortcuts
  as round favicon tiles. Search and shortcuts open in the browser page. No
  greeting, no tile grid of features.
- **Games:** a header row (title, count, Library/Webports segmented control,
  search). Below it, a grid of 1:1 covers, 7 columns at 1440 and fluid
  `minmax`, each with its name. Hover shows an accent outline and a heart
  toggle. Clicking opens the game player overlay, which has a top bar with the
  title, favourite, download as HTML, fullscreen and close. The webport and CDN
  proxy paths are kept from `b.games.js`.
- **Movies & TV:** a header (title, Movies/TV segmented, search), then a 2:3
  poster grid. Detail at `#/movies/:type/:id` shows the backdrop fading into the
  page, the title, metadata, play, and a season/episode picker for TV. The
  player is a full-window overlay that ports the custom HLS player and its
  controls (lazy-loaded `hls.js`, keyboard shortcuts, subtitles, PiP, volume).
  The `fullscreenchange` listener leak is fixed by cleaning it up on unmount.
- **Manga:** a header (title, MangaDex/MangaPill segmented, search), then a 2:3
  cover grid. Detail shows the cover, metadata and chapter list. The reader is a
  vertical strip with prev/next chapter.
- **Browser:** the same layout and behaviour as today (toolbar with
  back/forward/reload, omnibox, extension buttons, fullscreen; collapsible
  vertical tab list; extension popup; error bar), rebuilt in React and the new
  tokens. The rail stays to its left.
- **Settings:** a page, not a modal. A left list of sections (General,
  Appearance, Cloaking, Panic, Proxy, Credits) and a column of rows on the
  right, each with a label, description and control. All existing settings,
  plus "Keep sidebar open".
- **What's new:** a dialog with the existing collapsible version entries. The
  unread logic is unchanged.
- **Announcement banner:** a slim bar across the top of the content area,
  dismissible, same `id` logic.

### Browser engine

`src/pages/browser/engine.ts` keeps the imperative core of `b.browser.js`:
service worker registration, the epoxy transport, the Scramjet controller,
Sapphire, `ensureBundled`, frame plugins (HistoryUrlFix, KeyRelay, UrlWatcher,
CatchEscapedLinks), and `proxyFrame` for games. It exposes a tab store
(`tabs`, `activeId`, `open(url)`, `close(id)`, `navigate(id, input)`, `back`,
`forward`, `reload`) and emits changes.

React renders the toolbar and tab list from the store. Each tab's iframe lives
in a `TabFrame` component that creates the iframe imperatively in a ref'd
container and hands it to `controller.createFrame`. A new iframe is created per
navigation, keyed by a navigation counter, exactly as today. Internal tabs
(`breeze://home`) render `<Home/>`.

Dynamic imports of `assets/vendor/*.mjs` use URLs built from the document base
(`new URL("assets/vendor/…", document.baseURI)`) with `/* @vite-ignore */`, so
they keep resolving whichever chunk the engine ends up in.

### Overlays that touch the whole document

- The game player and movie player render through a portal into `#overlay-root`,
  a sibling of `#root`. Making the rest of the page `inert` applies to `#root`
  only.
- Settings' document-level handlers (panic key in capture phase, `beforeunload`
  confirm-leave, `visibilitychange` cloak-on-blur, launch mode) move to a
  `useDocumentBehaviours()` hook mounted once in `App`.
- `b.ads.js` becomes `src/lib/ads.ts`, installed once. Its "games are active"
  check reads the route and player state instead of body classes.
- Body classes that other code relied on (`browser-open`, `settings-open`,
  etc.) are not kept; nothing outside React reads them any more.

## Visual system

> Revised 2026-10-20 after user review. This replaces the original token table
> (neutral #0c0d10, Figtree, aqua default accent, 64px rail, "no glow/pill"
> rules). The user rejected that as generic ("vibed", "no soul") and asked for
> the **current breeze design language**, with the VAPOR-style sidebar only.
> Approved reference renders: `.superpowers/sdd/2026-10-20-react-port-redesign/design-refs/v5/`
> (`v5.png` collapsed, `v5-open.png` open; `v5.html` holds the exact CSS).

The rule is to keep the current site's language and build the new parts from
its own pieces. The source of truth for values is the legacy CSS
(`legacy.html` + `assets/css/index.css`, `settings.css`, `games.css`,
`dropdowns.css`, `motion.css`).

- **Ground and surfaces (dark):** `--bg #000`. Cards and controls are `--card #070707`,
  with hover `--card-hover #0e0e0e` and keycaps `--bg-4 #101010`. Panel ground is
  `#050505` with a `0 0 0 1px rgba(255,255,255,.06)` edge. Text: `--text #d4d4d4`,
  `--text-bright #fff`, `--text-2 #a3a3a3`, `--text-muted #8a8a8a`. The light
  appearance keeps the legacy light set.
- **Accent:** the legacy default comes back. `default` is white in dark
  (`#ffffff` / on-accent `#0a0a0a`) and `#111111` / `#ffffff` in light, as in the
  original `assets/css/colors/default.css`. The other accents and the custom colour
  are unchanged. The accent fills the active item (the white row in the sidebar,
  the segmented thumb, switch tracks, selected chips).
- **Type:** the font setting's default stays **Lexend** (the legacy default). The
  Figtree default and the lexend→figtree migration are dropped. Titles are big,
  heavy and lowercase, like the legacy pages: the home wordmark is 50px/700 at
  −0.04em; page titles such as "games" and "movies" use legacy sizes.
- **Voice:** lowercase UI copy where the legacy site was lowercase (page titles,
  placeholders, status lines such as "search through 165 games" and "the source is
  not responding"). The splash lines are kept.
- **Shape:** the legacy radii are `--r-pill 999px` (search, keycaps, segmented,
  chips, buttons), `--r-md 16px` (cards, shortcut tiles, covers) and
  `--r-lg 22px` (panels, dialogs, widgets). Pills are fine where the legacy site
  used them.
- **Background grid:** a full-screen grid of 14px cells at
  `rgba(255,255,255,.018)`, barely visible and controlled by the `showGrid`
  setting. It replaces the old 24px dot grid.
- **Sidebar (the redesign's one structural change):**
  - **Collapsed:** a floating panel inset 8px from the window, **44px wide**,
    `#050505`, radius 16, with a 1px edge. Rows are 32px with 15px icons. From top
    to bottom: the scroll logo, then home / games / movies & tv / manga /
    browser, a divider, the favourite games as 20px round covers, flexible space,
    then discord (`#5865f2`), what's new and settings. The active row is a white
    pill (accent) with dark icon ink.
  - **Open** (hover, focus or click): the same panel grows to 248px with radius
    22 and shows the "breeze" brand row and lowercase labels. The active row is a
    full-width white pill. A "favourites" label appears, and the quick actions
    become three equal `--card` pills. The page behind gets a
    `rgba(0,0,0,.5)` scrim and a 6px blur.
  - **Games:** the games row's chevron drills into the games panel inside the
    same open panel (R12, no Games page).
  - **Behaviour:** intent timings, keyboard, pinned mode and the narrow-screen
    drawer stay as specified in "The rail".
- **Home:** the legacy home, unchanged in proportion:
  - the 50px wordmark;
  - a 500px pill search on `--card` with an "Enter" keycap pill;
  - 72×80 radius-16 shortcut tiles.
  - **New:** a widget row 56px below, made of radius-22 `--card` cards:
    - a clock with a lowercase date and time;
    - **jump back in**, the newest recent item with its cover, title and when it
      was played (hidden when there are no recents);
    - **what's new**, the newest version as a `--bg-4` pill, which opens the
      what's new dialog.
- **Glow, glass and motion:** the legacy search shadow (`--elev-1`) and the
  hover scale on buttons are kept. The glass setting keeps its behaviour. No
  new decorative effects: no gradients, no added glow, no ambient animation.
- **Icons:** the Hugeicons sprite only. Discord uses its sprite icon in
  `#5865f2`.


### Revision 2026-10-21: island nav, grid wind, one search

The user rejected every sidebar ("it's still a sidebar") and approved three
changes. They supersede the sidebar parts of this spec ("The rail" section and
the Sidebar bullet under Visual system). Approved renders are in
`.superpowers/sdd/2026-10-20-react-port-redesign/design-refs/v6/`:
`nav-a.png`, `nav-a-sheet.png`, `v6.mp4` / `v6-search.png`. The HTML sources
(`nav-a*.html`, `v6*.html`) hold the exact CSS and JS.

- **Island nav (replaces the sidebar).** One floating pill, bottom-centre,
  22px from the bottom.
  - **Shape:** 52px tall, 8px side padding, radius 999, `#070707`, with
    `0 0 0 1px rgba(255,255,255,.07)` and a deep soft shadow.
  - **Contents, in order:**
    - the scroll logo (goes home);
    - a divider;
    - home, games, movies & tv, manga, browser;
    - a divider;
    - discord (`#5865f2`), what's new (bell, with an unread dot) and settings.
  - **Items:** 36px round icon buttons, icons 16px, muted `#8a8a8a`.
  - **Active:** a white pill with dark ink.
  - **Hover / focus:** that item alone widens into an icon plus a lowercase
    label pill (`#141414`, white text), with a smooth width transition. The
    others stay icons.
  - **Games:** opens a **sheet** rising out of the island, without
    navigating:
    - 520px wide, radius 22, `#070707`, docked 8px above the island;
    - library / webports / favourites pill tabs (accent-filled when active);
    - a pill filter field;
    - a grid of 1:1 covers (radius 14) with names, a heart on hover, and
      lazy images;
    - the page dims behind it, and Escape or an outside click closes it;
    - picking a game opens the game player.
  - **Kept from the rail work:** the favourites and recents ordering, the
    Library/Webports catalogs, hearts, status/retry and keyboard support
    (arrow keys within the island, Escape).
  - **Narrow screens (< 560px):** the island keeps the logo, the sections
    and settings. Discord and what's new move into the settings dialog.
  - **Removed:** the rail, the pinned mode, the drawer, the scrim on hover and
    the "keep sidebar open" setting (the stored `railPinned` key stays,
    unused).
  - **Page layout:** pages reserve about 96px at the bottom so content never
    sits under the island.
  - **Later (not in this pass):** the island showing browser tabs or game
    controls in context.
- **Grid wind.** The faint 14px grid gets one canvas layer underneath the
  content:
  - cells the pointer passes light up at most about 5.5% white, decaying by
    ×0.94 per frame;
  - one gust crosses the page once on first load;
  - monochrome cells only;
  - off when Animations are off, under reduced motion or when the grid
    setting is off;
  - paused when the tab is hidden;
  - the canvas is never larger than the viewport, so it stays cheap.
- **One search.** The home search drops a results card under the pill as you
  type:
  - radius 22, `#070707`, rows 44px, radius 14;
  - **games** first (instant, from the local and webports catalogs, with
    covers; ↵ plays the top game);
  - then **manga** and **shows** (debounced, through the existing APIs);
  - then "search the web for "…"" using the chosen search engine;
  - arrow keys and Enter work, Escape closes it, and the matched text is
    bolded;
  - shortcuts and widgets hide while results are showing.

## Build and dev

- **Dev:** `npm run dev` runs Vite on 5173 with the repo root as root.
  `/api`, `/games`, `/healthz` and `/readyz` are proxied to the Bun server at
  `BREEZE_API` (default `http://127.0.0.1:3000`), and `npm start` runs the
  server. Vite serves `assets/`, `scramjet/`, `controller/` and `sw.js` as
  files.
- **Build (`npm run build`):**
  1. `vite build` with `base: "./"` and `build.assetsDir: "assets/app"`
     outputs `dist/index.html` and the hashed chunks.
  2. The script copies the static directories (`assets/{img,fonts,vendor,json,
     extensions,icons,css/colors}`, the head scripts, `scramjet/`,
     `controller/`, `sw.js`).
  3. It obfuscates the app chunks with the existing obfuscator options, after
     the relative-path rewrite.
  4. It writes `.breeze-build.json`.

  Relative `./` URLs work at the server root and at CDN paths because routing
  is hash-based.
- **SVG build:** `build-svg.mjs` keeps its pipeline (XHTML serialisation,
  CDATA, shim, path audit). It needs one verified change. Vite emits
  `<script type="module" src="./assets/app/…">`, and whether module scripts
  execute inside the SVG `foreignObject` document is unverified. If they
  don't, the SVG build switches to an IIFE bundle (`vite build --mode svg`
  with `output.format: "iife"` and `inlineDynamicImports`). The existing bug
  where `sapphire.mjs` keeps a root-absolute import is fixed while we're there.
- **Checks (`npm run check`):** `tsc --noEmit`, `vitest run` (the ported
  pure-module tests plus new ones for router, favourites/recents, settings
  migration and rail panel state), `node --test` for the head scripts that
  remain classic, and the existing Bun server tests.

## Removed

These go once their replacements land:
- The UI modules `b.app.js`, `b.index.js`, `b.browser.js`, `b.browser.url.js`,
  `b.dropdown.js`, `b.games.js`, `b.games.data.js`, `b.movies.js`,
  `b.manga.js`, `b.settings.js`, `b.settings.data.js`, `b.announcements.js`,
  `b.announcements.data.js`, `b.extensions.js`, `b.background.js`,
  `b.motion.js`, `b.icons.js` and `b.ads.js`, with their tests (ported to
  vitest where the logic survives).
- The dead code: `b.logs.js`, `b.cloud.session*.js`, `b.globals.test.js`,
  `cloud-player.css`, the empty `toasts.css`.
- The old CSS in `assets/css/*.css` except `colors/`.

`server/stratus` and the guard's cloud tables are server-side dead code and are
left for a separate cleanup.

## Testing and verification

- Unit tests (vitest) for every ported pure module, keeping the existing cases,
  plus the new logic listed above.
- A real-browser pass with the dev server at 1440×900, 1366×768 and 390×844,
  dark and light, two accents, Glass on/off, and Disguise text on:
  1. Rail collapsed, open and pinned, and the Games panel with filter and
     favourites.
  2. Home search into the browser, and a proxied page loading.
  3. A local game and a webport playing, and a download.
  4. A movie detail page and the player (HLS playing).
  5. Manga search, detail and reading a chapter.
  6. Every settings section, and that saved settings survive a reload.
  7. Panic key from inside a proxied page and a game. Cloak title on blur.
     about:blank launch.
  8. What's new opening for an unseen entry.
- Impeccable's mechanical detector (`impeccable detect`) runs over the changed
  UI and its findings are fixed. `DESIGN.md` is written at the end.
- `npm run build`, then the production server from `dist/` is smoke-tested.
  `npm run build:svg -- --profile <profile>` is built and its `index.svg`
  opened in a browser.

## Risks

- **Module scripts in the SVG build.** They may not run inside the
  `foreignObject` document. The IIFE fallback is planned and verified in the
  SVG task.
- **Browser engine regressions.** It is the most stateful code. It is ported
  with its logic intact, and the frame lifecycle (new iframe per navigation) is
  kept exactly.
- **Glyph observer cost on large renders.** The Games grid (165 cards) and the
  rail list trigger glyph sweeps. The rail list is windowed, and the grid render
  is measured with Disguise text on.
- **Existing users' look.** Users who saved `lexend` move to Figtree once.
  Users who saved another font or accent keep their choice.
