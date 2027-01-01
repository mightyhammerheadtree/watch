# breeze design system

This file describes the interface as it is built: a Vite + React app in `src/`, styled with plain co-located CSS.
The values come from `src/styles/tokens.css`, `base.css` and `interaction.css`, `src/island/island.css`, `src/ui/ui.css`, and the page stylesheets.
Product context lives in `PRODUCT.md`.

The rule behind every choice is to keep the original breeze language: a black ground, near-black cards, a white accent, Lexend, a lowercase voice, and pills.
New parts are built from those same pieces.
Creativity goes into behaviour (the island, grid wind, one search, springs), not decoration.

## Tokens

### Colour

Dark is the base set, and `:root[data-appearance="light"]` swaps it for the light set.
`.surface-dark` re-scopes the dark set. Menus, the browser tab list and the players use it, so they stay dark in light mode.

| token | dark | light | used for |
|---|---|---|---|
| `--bg` (`--ground`) | `#000000` | `#f4f4f4` | page ground |
| `--bg-1` | `#040404` | `#ffffff` | dialogs, settings panel, browser frame |
| `--bg-3` | `#080808` | `#f0f0f0` | inner cards (what's new entries) |
| `--bg-4` | `#101010` | `#e8e8e8` | keycaps, empty covers; also `--field` |
| `--raise-solid` (`--raise`, `--card`) | `#070707` | `#ffffff` | island, sheet, search pill, tiles, widgets |
| `--raise-2` (`--card-hover`) | `#0e0e0e` | `#efefef` | hovered and focused cards, sheet filter |
| `--text` | `#d4d4d4` | `#262626` | body text |
| `--text-bright` | `#ffffff` | `#111111` | titles, active labels, state-layer ink |
| `--text-2` | `#a3a3a3` | `#525252` | secondary text |
| `--text-muted` (`--text-3`) | `#8a8a8a` | `#666666` | meta, placeholders, idle island icons |
| `--line` / `--line-2` | white 6% / 8% | black 6% / 8% | hairlines |
| `--grid-line` | white 1.8% | black 1.8% | the background grid |
| `--scrim` | black 60% | black 35% | behind dialogs |
| `--danger` | `#ff8a8a` | `#c62828` | errors |

These are derived tokens:

- `--field` is `--bg-4`.
- `--field-hover` mixes the field with 8% of `--text-bright`.
- `--hover` and `--press` are `--text-bright` at 8% and 12%.
- `--accent-container` is the accent at 16% over `--bg-1` (34% in light).
- `--accent-ink` is the accent where it is the text or icon colour itself (links, pressed hearts). Dark mode uses the accent as is; light mode caps its OKLCH lightness at .5 (a 55% mix with black where relative colours are missing), so pastel accents stay readable on white.
- `--island-dim` is the ground at 75%.

The light `--text-muted` is `#666`, not the legacy `#737373`: the legacy value read at 4.3:1 on the light ground and 3.9:1 on fields.

**Accent:** `--accent` and `--on-accent` are not defined in `tokens.css`. They come from `assets/css/colors/<id>.css`, or from the custom-accent style block.

- The default accent is white with `#0a0a0a` ink in dark, and `#111111` with white ink in light.
- The accent fills whatever is active or selected: the island indicator, the segmented thumb, switch tracks, selected chips and options, the active browser tab and primary buttons.
- It is a fill, never a glow.

**Fixed colours:**

- Discord is `#5865f2`.
- Over images and video, the players and cover hearts use black and white alphas.
- Select menus are `rgba(24,24,24,.8)` with a 16px blur.

Nothing else hardcodes a colour.

### Type

- **Font:** `--font` is Lexend, the font setting's default. The setting swaps the family, and the head script's glyph font is the fallback.
- **Body weight:** `--font-weight` is the body text weight: 350 for Lexend (loaded as the 300..700 variable font), which reads heavy at 400, and 400 for every other font. `applyFont` sets it from the font's `weight`. Titles, row labels (settings rows are 500) and controls keep their own explicit weights.
- **Scale:** the sizes are in rem, so the Interface size setting (which sets the root font size) scales the type.

| token | size | use |
|---|---|---|
| `--fs-xs` | .75rem (12) | group labels, result kinds, widget captions |
| `--fs-sm` | .8125rem (13) | controls (small), notes, counts |
| `--fs-md` | .875rem (14) | body, buttons, rows |
| `--fs-lg` | .9375rem (15) | dialog titles |
| `--fs-xl` | 1.375rem (22) | |
| `--fs-hero` | 3.125rem (50) | the home wordmark, `clamp(36px, 5vw, 50px)` |

- **Weights and tracking:** page titles ("movies", "manga") are 2rem/700 at −.04em, and the wordmark is 700 at −.04em.
- **Voice:** UI copy is lowercase where the legacy site was lowercase: page titles, placeholders, status lines ("filter 165 games", "the source is not responding"), and the product name "breeze".

### Shape

| token | value | use |
|---|---|---|
| `--r-pill` (`--r-ctl`, `--r-key`) | 999px | the island, search, buttons, fields, segmented, chips, keycaps, tabs |
| `--r-md` (`--r-card`) | 16px | cards, shortcut tiles, covers, menus |
| `--r-lg` | 22px | the sheet, dialogs, the settings panel, widgets, the results card, the browser frame |

The sheet covers and the result rows use 14px, from the approved v6 render.

### Spacing and layout

- **Controls:** 36px tall, or 32px for the small size. Island items are 36px, and result rows are 44px.
- **Pages:** pages centre in `min(100%, 1120px)` with 24px gutters and 56px top padding.
  - Poster grids use `repeat(auto-fill, minmax(158px, 1fr))` for movies and `minmax(168px, 1fr)` for manga, dropping to 120 and 124px on phones.
- **Home:**
  - the search pill is 500px wide and at least 52px tall;
  - the shortcut tiles are 72×80;
  - the widgets sit in a row of radius-22 cards.
- **Island clearance:** `.content-page` keeps `--island-space` (96px) clear under every page.
  - The browser page is "bare": it has no island and keeps no space.

### Elevation

| token | value | use |
|---|---|---|
| `--elev-1` | `0 1px 2px rgba(0,0,0,.16), 0 10px 28px -14px rgba(0,0,0,.45)` | the legacy search shadow |
| `--elev-2` | `0 14px 36px -10px rgba(0,0,0,.55)` | dialogs, menus |
| `--shadow-island` | a 1px white-7% edge plus `0 20px 50px -18px rgba(0,0,0,.95)` | the island |
| `--shadow-sheet` | the same edge plus `0 24px 60px -20px rgba(0,0,0,.95)` | the sheet |

In light mode the two island and sheet shadows use `--line-2` for the edge and black at 25% for the drop.

## The island nav

There is no sidebar. Navigation is one floating pill, bottom-centre (`src/island/`).

- **Geometry:** the pill sits `--island-bottom` (22px) from the bottom, is `--island-h` (44px) tall, has 4px padding and 4px gaps, is `--raise`, and uses `--shadow-island`.
- **Items:** each item is a 36px circle with a 20px icon in `--text-muted`.
- **Order:**
  - the scroll logo, which is home;
  - games, movies, manga, music and browser, then roblox (the Roblox mark; not a page: it opens roblox.com in a browser tab and the sign-in guide dialog);
  - a divider (1×20px);
  - discord (`#5865f2`), what's new (a bell with a 6px accent unread dot) and settings;
  - while music is queued (and Settings → General allows it), a divider and the music player: the cover in a 2px progress ring (a functional `conic-gradient` in the accent), title and artist (up to 112px, hidden under 900px), play/pause and next (hidden on phones). The cover opens the now playing view.
- **Active:** one `--accent` indicator pill with `--on-accent` ink. It slides between items on the bouncy spring (`Island.tsx`).
- **Hover / keyboard focus:** only that item widens into icon + lowercase label, padding `0 10px 0 12px` on `--island-hover`.
  - The label opens to its measured width on the bouncy spring.
  - Labels are always in the DOM, so they name the item.
- **Press:** a 12% state layer, and a squish to .92.
- **Keys:** arrow keys move between items, Enter activates, and Escape closes the sheet.
- **Phones (< 560px):** discord and what's new move into the settings dialog, and labels stay folded.
- **Browser page:** the island is hidden there. The browser has its own chrome and close button.

### The games sheet

Games has no page. The games item raises a sheet out of the island.

- **Size and place:** the sheet is `min(520px, 100vw − 16px)` wide, with 12px padding, radius 22 and `--raise`. It is docked 12px above the island.
- **Motion:** it springs up from the games item (`sheet-in`, scale .9 → 1) and drops away in 140ms without overshoot.
- **Contents:**
  - library / webports / favourites pill tabs, accent-filled when selected;
  - a 38px pill filter on `--card-hover`;
  - a windowed grid of square covers (radius 14). It has 6 columns, or 4 under 420px, and shows about 1.5 rows.
- **Hearts:** a 24px heart sits on each cover, shown on hover or focus and always once filled.
- **Closing:** the page fades toward the ground behind it (`--island-dim`, a functional dim, not decoration). Escape, an outside press, or focus leaving it closes the sheet.
- **Playing:** picking a cover opens the game player.

## Music

`#/music` (`src/pages/music/`) is search plus your library; albums, artists and playlists are pages of their own (`#/music/album|artist|playlist/<id>`, liked songs is `playlist/liked`). It reuses the movies page's head, ground and 158px card grid.

- **Song rows:** 56px, radius 14, `--card` on hover. Cover (40px, radius 8) or track number, title over artist links, album (wide screens), heart, time and a "more" menu. Pressing a row plays the list from that song.
- **Menus:** the Select menu's look (`MenuButton`), with "add to playlist" as a second page and a back item. A song's menu also downloads it, as does the button beside the heart in now playing: the lossless file, saved as "Artist - Title.flac".
- **Toast:** one frosted line above the island confirms queue and playlist changes.
- **Import from Spotify:** the last library card, beside "new playlist", opens a dialog for a public playlist or album link. A progress bar counts the songs as they are matched against the catalogue (title, artist and length; no guessing), then a summary names what was found, lists what was not, and offers the new playlist. Spotify gives only the first 100 songs of a playlist, and the dialog says so.
- **Player:** one `<audio>` for the whole app (`src/stores/player.ts`), so music plays on across pages; the queue, shuffle, repeat, volume and position are saved. A movie opening pauses it.
- **Mini player** (`MiniPlayer`): the island's player also sits in the browser toolbar (32px buttons) and the game player's bar, so music stays in reach where the island is hidden. One setting (Settings → General → Music player) turns all three off.

### Now playing

A full-window view (`src/overlays/NowPlaying.tsx`): cover and controls on the left, lyrics (`<am-lyrics>`, fed TTML by the server) or the queue on the right.

- **Backdrop:** the cover, pre-blurred once into a 64px canvas, as three feathered layers turning slowly (40–80s) under a 42% black scrim. It is the one ambient animation in the app, asked for by the owner; it holds still with Animations off or reduced motion.
- **Cover accent:** the cover's most vivid hue (`palette.ts`), lifted to 60–74% lightness, replaces `--accent` inside the view, with whichever ink contrasts more. Colourless covers keep the app accent.
- **Fills:** inner fills are white tints (8–20%) rather than near-black, so rows and tracks sit on the colour.
- **Queue:** upcoming songs reorder by dragging their grip (pointer and touch; the rows between glide aside by one row, the list scrolls near its edges) or with the arrow keys on the grip. Only the play order changes; turning shuffle off still restores the order songs were queued in.
- **Stacking:** the view portals into `#overlay-root` at z-index 850, above the game player, which makes `#root` inert; Escape closes the view first, then the game.

## Grid wind

`html.has-grid .shell::after` draws a 14px grid in `--grid-line` (1.8%) over the whole window. `src/app/GridWind.tsx` adds one canvas under the page:

- **Pointer:** cells the pointer crosses light up, white at most 5.5% (`PEAK .055`), and fade by ×0.94 per frame.
- **Gust:** one gust crosses the page once per load, after the launch screen starts to fade.
- **Colour:** cells are monochrome only.
- **When it runs:** it is off with Animations off, under `prefers-reduced-motion`, or with the grid setting off. It pauses on the browser page and while the tab is hidden, and draws no frames once every cell has faded.
- **Cost:** the canvas is never larger than the viewport.

## One search

The home search is one field for everything (`src/pages/home/`). Typing drops a results card under the pill:

- **The card:** 500px wide, radius 22, `--raise-solid`, with a hairline edge. Rows are 44px with radius 14.
- **Groups, in order:**
  - **games**: up to 3, instant, from the local and webports catalogs, with covers. "play ↵" marks the top one.
  - **manga** and **shows**: up to 2 each, through the existing APIs, debounced 250ms.
  - **web**: "search the web for "…"" with the chosen engine.
- **Keys:** arrow keys move, Enter takes the highlighted row, and Escape or an outside press puts the card away. The matched text is bold.
- **Layout:** shortcuts and widgets step aside while results show.
- **Shortcut:** `/` focuses the search from anywhere except a text field.

## Components (`src/ui`)

All controls are borderless pills on the `--field` fill, and whatever is selected takes the accent. Fills never change on hover; hover and press are the shared state layer.

| component | notes |
|---|---|
| `Button` | 36px (32px small) pill, 0 16px. Variants are `primary` (accent fill), `ghost` (field) and `plain`. Disabled is opacity .45. |
| `IconButton` | a round 36/32px `Button`. Its `label` becomes the aria-label. Squish .92. |
| `Icon` | Discord icon sprite only (`ICON_NAMES`). No emoji, no other set. |
| `Segmented` | a pill track on the field with an accent thumb that slides on the soft spring. The selected option shows a leading check without changing width. `role="radiogroup"`. |
| `Switch` | 44×26 track, accent when on. A 20px knob drawn at 16px when off, with a check when on and a round halo state layer. `role="switch"`. |
| `Select` | a pill trigger and a fixed menu (`.surface-dark`, frosted, radius 16) that pops from its edge. The selected option takes the accent. |
| `TextField` | a pill on the field. Focus draws an inset 1.5px accent ring at 55%. |
| `Range` | a 6px pill track filled with the accent, and an 18px accent thumb that grows on hover and press. |
| `Keycap` | a small `--bg-4` pill at 11px (the search's "Enter"). |
| `Dialog` | a radius-22 `--bg-1` panel over the scrim with a 4px blur. Focus moves in and is trapped, Escape closes it, and it springs in from .94. |

## Motion

Things arrive on a spring and leave quickly without overshoot. The tokens are in `tokens.css`, and the same curves are in `src/ui/motion.ts` for the Web Animations API.

| token | value | used by |
|---|---|---|
| `--spring-bouncy` / `--d-spring` | sampled damped spring, ~8% overshoot, 560ms | the sheet, dialogs, the settings panel, menus, switch knobs, the island indicator and labels, the chevron flip |
| `--spring-soft` / `--d-spring-soft` | ~3% overshoot, 440ms | the segmented thumb and labels, the page settle (6px up), the results card, browser tabs |
| `--d-fade` | 160ms on `--ease` | fades paired with a spring |
| `--d-exit` / `--ease-exit` | 140ms, `cubic-bezier(.4,0,1,1)` | every exit |
| `--t-fast` | 130ms | colour and state-layer changes |
| `--t-island` | 200ms | island colours |

- **Fallback:** `linear()` springs fall back to `cubic-bezier(.34,1.56,.64,1)` and `(.34,1.3,.64,1)`.
- **Animations off:** Animations off (`html.no-motion`) and `prefers-reduced-motion` set every spring and exit duration to 0 and cap fades at 120ms of opacity. Each component stylesheet also drops its own transforms. The ripple, the squish and the wind are skipped.
- **Overlays:** they stay mounted for their exit through `usePresence`.

## Interaction layer (M3, lightly)

`src/styles/interaction.css` and `src/ui/press.ts` provide the state layers, ripple, squish and focus ring.

- **`.sl` (state layer):** an `::after` in the element's own ink (`currentColor`, or `--sl-ink`).
  - It shows at 8% on hover (pointer devices only), 10% on keyboard focus and 12% pressed.
  - It is clipped to the element's shape and takes no room.
  - On an accent fill the ink is the on-accent colour.
- **`.sl-press`:** the same, but with no hover layer. It is for rows that have their own highlight.
- **Ripple:** a wave of the ink at 12% that spreads from the pointer inside any `.sl` / `.sl-press`. It grows over 380ms and fades over 220ms. On touch it waits 70ms, in case the touch is a scroll.
- **Squish (`.squish`):** the element gives to `--squish` (.96 by default, .92 for small round buttons) in 90ms and springs back.
- **Focus:** the focus ring shows for keyboard focus only (`:focus-visible`). It is 2px of the accent with a 2px gap. On an accent fill it is drawn in `--text-bright`.

## Glass mode

The Glass setting (`html.glass`) makes surfaces translucent and frosts what is behind them. It is meant for use over a custom background.

- **Translucency:** `--raise` becomes `--raise-solid` at 70%.
- **Frost:** only `.glass-surface` elements blur (16px, saturate 1.2): the island, the sheet, the search pill, tiles, widgets, dialogs and menus. Opaque surfaces never pay for a blur.
- **Settings:** the settings panel uses `--bg-1` at 66% with a 22px blur. Under glass its scrim gives up its own blur and fades its colour instead of its opacity.
  - An ancestor with a backdrop filter or an opacity animation in effect would otherwise wall the panel off from the page.
  - The page settle animates `translate` only, for the same reason.
- **Inner fills:** inside movies, manga, settings and the browser, inner fills become `--text-bright` tints at 7% (13% hovered).
- **Browser:**
  - the browser ground goes transparent;
  - the tab list is always frosted;
  - the frame is frosted only while the internal new-tab page shows (a live proxied page is opaque);
  - the omnibox field is frosted.
- **Background:** `#backdrop` is dimmed toward the ground by `--backdrop-dim` (40% by default).

## Light mode

The light appearance is the legacy light set (above), with `--text-muted` darkened for contrast.

- **Stronger tints:** light mode tints harder where 16% would vanish, so `--accent-container` is at 34%.
- **Accent ink:** links and pressed hearts use `--accent-ink`, never `--accent`, so they read on white.
- **Scrim and shadows:** the scrim is black at 35%, and the island and sheet shadows are lighter.
- **Always dark:** these stay dark in light mode, as in legacy:
  - the browser tab list;
  - select menus;
  - the game and movie players;
  - the browser error bar.

## Disguise text

Disguise text (on by default) swaps letters for lookalikes across the whole document. The head script `assets/js/b.glyphs.js` does it by observing and rewriting text nodes, attributes and the title in place.

- **App code never reads text back from the DOM** (`textContent`, `innerText`, `placeholder`, `aria-label`, `document.title`). It reads state. The DOM may hold disguised glyphs at any time.
- **Writing is fine.** `applySettings` writes the cloaked title, and the glyph layer disguises it.
- **Selectors:** tests and automation select by class or `data-*` (`data-island-key`, `data-control`, `data-game-close`), never by visible text or labels.
- **Literal text:** elements that must stay literal carry `data-glyphs="off"`.
- **Launcher:** launcher documents (about:blank / blob) sit outside the observed page, so `launcherTitle` disguises their title itself.

## Do

- Start from the legacy values (`git show 030c33c^:assets/css/index.css` and friends) before inventing a number.
- Reach for a token. If a value repeats, it becomes a token. If it is new, it needs a reason.
- Put new ideas into behaviour: springs, state layers, the island, the wind, one search.
- Keep copy lowercase, short and plain.
- Fill what is active with the accent. Keep the rest on `--card` / `--field` fills with no borders.
- Check both appearances, glass over a background, 390px, and Animations off.

## Don't

- No sidebars or rails in any form. Navigation is the island.
- No gradients for decoration, no glow, no gradient text, no ambient animation. The gradients that exist are functional: the sheet dim, the movie backdrop's fade mask, the player's control scrims, and the grid itself.
- No invented logos or marks. The breeze scroll (`assets/img/fav.webp`) and the "breeze" wordmark are the brand.
- No emoji or non-Discord glyphs as icons.
- No borders to separate regions. Use fill levels.
- No styles copied from other sites, and no "vibed" decoration added to make a screen feel richer.
- No reading text back from the DOM.
