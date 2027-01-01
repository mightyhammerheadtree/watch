# React Port and Rail Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace breeze's classic-script frontend with a Vite + React + TypeScript app built around a VAPOR-style rail, while keeping every existing behaviour working.

**Architecture:** Vite serves the repo root. `index.html` keeps the classic head boot scripts (config, update, appearance, glyphs, monitor), the fake launch screen and the scramjet/controller globals, then mounts React into `#root`. The pure logic modules are ported to TS with their tests. The UI is rebuilt as components around a hash router and a rail shell. The proxy browser keeps an imperative engine behind a small store. The production build is `vite build`, then a copy of the static dirs, then obfuscation.

**Tech Stack:** Vite 8, React 19, TypeScript 7, Vitest 5 (+ jsdom for store/DOM tests), plain co-located CSS, the Hugeicons sprite, Bun server (unchanged).

**Spec:** `docs/superpowers/specs/2026-10-20-react-port-redesign-design.md`. Read it before starting any task. `PRODUCT.md` holds product truth.

## Global Constraints

- Node ≥ 20, Bun ≥ 1.3. Install with `npm install`; `package-lock.json` is the lockfile that gets updated.
- Dependencies: `react`, `react-dom` (19.x). Dev: `vite` (8.x), `@vitejs/plugin-react` (6.x), `typescript` (7.x), `vitest` (5.x), `jsdom`, `@types/react`, `@types/react-dom`. Add **no other** runtime dependencies (no router, no state library, no CSS framework, no UI kit). `hls.js` stays lazily loaded from jsDelivr as today.
- `base: "./"` everywhere. **No root-absolute URLs** in source (`"/assets/…"` is forbidden). Build asset URLs with `asset(path)` from `src/lib/asset.ts`.
- Routing is hash-based (`#/…`). Never use `history.pushState` paths.
- Settings storage key and format are unchanged (`localStorage.breeze_settings`), as are `breeze:theme`, `breeze_browser_collapsed`, `breeze_whatsnew_seen`, `breeze_banner_dismissed`, `breeze.movies.type`, `breeze.manga.source`, `breeze.ads.last`, `breeze_extensions` and IndexedDB `breeze_background`.
- New storage keys: `breeze_favorites` (string[] of game ids) and `breeze_recent` (RecentItem[], max 12).
- React code never reads text back from the DOM (`textContent`, `innerText`, `placeholder`, `document.title`), because disguise-text glyph swapping rewrites it. Read state instead.
- Icons come only from the Hugeicons sprite via `<Icon name="…"/>`. No emoji or Unicode glyph icons, and no other icon set.
- Visual tokens, radii, motion and type exactly as listed in the spec's **Visual system** section, revised on 2026-10-20 to the current breeze language. The reference renders are in `.superpowers/sdd/2026-10-20-react-port-redesign/design-refs/v5/`. Add no decorative effects beyond what the legacy site had: no gradient text, no added glow, no ambient animation, no greetings or eyebrows.
- UI copy follows the legacy voice: lowercase page titles, placeholders and status lines, as on the current site. The product name is always lowercase "breeze".
- Commit after each task with a message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do **not** stage `backends.json` or `ecosystem.config.js` (the user has uncommitted edits in them).
- Port faithfully: when a task says "port X", read the source file in full and keep its behaviour, edge cases and comments that explain *why*. Don't silently drop features.

## File map

```
index.html                         Vite entry (rewritten; old one kept as legacy.html until Task 14)
vite.config.ts  tsconfig.json  vitest.config.ts
src/main.tsx                       mounts <App/> into #root
src/app/App.tsx                    providers, shell, routes, document behaviours
src/app/router.ts                  hash router: parseRoute, formatRoute, navigate, useRoute
src/app/Shell.tsx / Shell.css      rail + content area + banner slot
src/lib/asset.ts                   asset(path) -> document-relative URL
src/lib/globals.ts                 typed access to window.breezeConfig/breezeApi/breezeAppearance/breezeGlyphs
src/lib/settings.ts                port of b.settings.data.js (+ figtree, railPinned, v2 migration)
src/lib/browser-url.ts             port of b.browser.url.js
src/lib/announcements.ts           port of b.announcements.data.js
src/lib/games.ts                   port of pure parts of b.games.data.js + game list loading/types
src/lib/extensions.ts              port of b.extensions.js
src/lib/home.ts                    pickSplashText + SEARCH_SPLASHES (from b.index.js)
src/lib/library.ts                 favourites + recents model (pure)
src/lib/ads.ts                     port of b.ads.js
src/lib/background.ts              port of b.background.js (IndexedDB)
src/stores/createStore.ts          tiny external-store helper
src/stores/settings.ts             settings store + useSettings + updateSettings
src/stores/library.ts              favourites/recents store + hooks
src/stores/ui.ts                   rail open/panel state, overlays (game player, movie player, what's new)
src/app/applySettings.ts           side effects of settings (port of b.settings.js apply())
src/app/useDocumentBehaviours.ts   panic key, confirm-leave, cloak-on-blur, launch mode
src/ui/*                           Icon, Button, IconButton, Segmented, Switch, Select, TextField, Range, Dialog, Keycap
src/rail/*                         Rail, RailMain, RailGames, QuickActions, useRailIntent
src/pages/home/*                   Home
src/pages/games/*                  GamesPage, GameCard, useGames
src/overlays/GamePlayer.tsx        direct game player (portal)
src/pages/movies/*                 MoviesPage, MovieDetail, api.ts
src/overlays/MoviePlayer/*         HLS player (portal)
src/pages/manga/*                  MangaPage, MangaDetail, MangaReader, api.ts
src/pages/browser/*                engine.ts, store.ts, BrowserPage, Toolbar, TabList, TabFrame, ExtensionPopup
src/pages/settings/*               SettingsPage + one file per section
src/overlays/WhatsNew.tsx, src/app/AnnounceBanner.tsx
src/styles/tokens.css  src/styles/base.css
src/test/setup.ts                  vitest jsdom setup (localStorage reset)
scripts/build.mjs                  rewritten for Vite
scripts/build-icons.mjs            adds heart, chevron-right, menu, discord
```

---

### Task 1: Scaffold Vite + React + TypeScript beside the old app

**Files:**
- Create: `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `src/main.tsx`, `src/app/App.tsx`, `src/lib/asset.ts`, `src/lib/globals.ts`, `src/test/setup.ts`, `src/lib/asset.test.ts`
- Move: `index.html` → `legacy.html` (keeps the old app reachable at `/legacy.html` in dev until Task 14)
- Create: new `index.html`
- Modify: `package.json` (deps + scripts). Do **not** modify `server.ts`.

**Interfaces:**
- Produces: `asset(path: string): string` returns `new URL(path, document.baseURI).href` for relative app paths, and throws if `path` starts with `/`. Also `breezeApi(path: string): string` and `config(): BreezeConfig` in `src/lib/globals.ts`, plus `appearance()` and `glyphs()` accessors returning the window objects (typed, possibly `undefined`).

- [ ] **Step 1: Install dependencies**

```bash
npm install react@19 react-dom@19
npm install -D vite@8 @vitejs/plugin-react@6 typescript@7 vitest@5 jsdom @types/react @types/react-dom
```

- [ ] **Step 2: Add `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["vite/client", "vitest/globals"]
  },
  "include": ["src", "vite.config.ts", "vitest.config.ts"]
}
```

- [ ] **Step 3: Add `vite.config.ts`**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const api = process.env.BREEZE_API || "http://127.0.0.1:3000";

export default defineConfig({
  base: "./",
  plugins: [react()],
  publicDir: false,
  server: {
    port: 5173,
    proxy: Object.fromEntries(
      ["/api", "/games", "/healthz", "/readyz"].map((p) => [p, { target: api, changeOrigin: false, ws: true }]),
    ),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsDir: "assets/app",
    target: "es2022",
    sourcemap: false,
  },
});
```

- [ ] **Step 4: Add `vitest.config.ts` and `src/test/setup.ts`**

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: { environment: "jsdom", globals: true, setupFiles: ["src/test/setup.ts"], include: ["src/**/*.test.{ts,tsx}"] },
});
```

```ts
// src/test/setup.ts
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
```

- [ ] **Step 5: Write the failing test for `asset()`**

```ts
// src/lib/asset.test.ts
import { asset } from "./asset";

describe("asset", () => {
  it("resolves relative paths against the document base", () => {
    expect(asset("assets/icons/hugeicons/sprite.svg")).toBe(new URL("assets/icons/hugeicons/sprite.svg", document.baseURI).href);
  });
  it("rejects root-absolute paths, which break the CDN build", () => {
    expect(() => asset("/assets/x.png")).toThrow(/relative/);
  });
});
```

Run: `npx vitest run src/lib/asset.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 6: Implement `src/lib/asset.ts` and `src/lib/globals.ts`**

```ts
// src/lib/asset.ts
// Every app URL is document-relative so the same bundle works at the server root,
// inside the about:blank/blob launcher and at a deep CDN path (index.svg).
export function asset(path: string): string {
  if (path.startsWith("/")) throw new Error(`asset(): use a relative path, got ${path}`);
  return new URL(path, document.baseURI).href;
}
```

```ts
// src/lib/globals.ts
// Typed access to the classic head scripts (assets/js/b.config.js, b.appearance.js, b.glyphs.js),
// which must run before first paint and therefore stay outside the bundle.
export interface BreezeConfig { api: string; wisp: string; pool?: unknown[]; ready: Promise<void>; build?: string }
export interface BreezeAppearance { sync(): void }
export interface BreezeGlyphs { enable(): void; disable(): void; set(on: boolean): void; isEnabled(): boolean; fontFamily: string }

declare global {
  interface Window {
    breezeConfig?: BreezeConfig;
    breezeApi?: (path: string) => string;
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
```

`breezeApi` falls back to a relative path when the head script is missing (tests). `b.config.js`'s real `breezeApi` already handles same-origin.

Run: `npx vitest run src/lib/asset.test.ts`. Expected: PASS.

- [ ] **Step 7: Move the old page and write the new `index.html`**

```bash
git mv index.html legacy.html
```

Write `index.html` with:
- Copy `<head>` from `legacy.html` **without** the `assets/css/*.css` links except `<link rel="stylesheet" href="./assets/css/colors/default.css" id="colorlink">`. Keep the gtag snippet, the favicon (`./assets/img/fav.webp`) and `color-scheme`. Replace Lato with Figtree: `https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&display=swap`.
- Head scripts, in order, as relative URLs: `./assets/js/b.config.js`, `b.update.js`, `b.appearance.js`, `b.glyphs.js`, `b.monitor.js`.
- `<body>`: the `#launch-screen` markup and its CSS (move the launch-screen rules from `assets/css/index.css`/`motion.css` into a `<style>` block in the head, so it paints before the bundle), then `<div id="root"></div><div id="overlay-root"></div>`, then `<script src="./scramjet/scramjet.js"></script><script src="./controller/controller.api.js"></script>`, the launch-screen dismiss script (copied verbatim), and `<script type="module" src="./src/main.tsx"></script>`.

- [ ] **Step 8: Minimal `src/main.tsx` and `src/app/App.tsx`**

```tsx
// src/main.tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles/tokens.css";
import "./styles/base.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
```

```tsx
// src/app/App.tsx
export function App() {
  return <main style={{ padding: 40 }}>breeze</main>;
}
```

Create empty `src/styles/tokens.css` and `src/styles/base.css` (Task 3 fills them).

- [ ] **Step 9: Scripts in `package.json`**

Set: `"dev": "vite"`, `"typecheck": "tsc --noEmit"`, `"test:unit": "vitest run"`. Keep `start`, `test:server`, `update`, `build:*` as they are. Leave `test:node`, `check` and `build` as they are for now (Tasks 13–14 change them).

- [ ] **Step 10: Verify**

Run: `npx tsc --noEmit && npx vitest run`. Expected: pass.
Run `BREEZE_API=http://127.0.0.1:3418 npm run dev` with the Bun server on 3418 (`PORT=3418 npm start`). Open http://localhost:5173/: the launch screen shows, then "breeze". `http://localhost:5173/legacy.html` still runs the old app.

- [ ] **Step 11: Commit**

```bash
git add -A index.html legacy.html package.json package-lock.json vite.config.ts vitest.config.ts tsconfig.json src
git commit -m "Scaffold Vite + React + TypeScript beside the classic app"
```

---

### Task 2: Port the pure logic modules to TypeScript

**Files:**
- Create: `src/lib/settings.ts`, `src/lib/browser-url.ts`, `src/lib/announcements.ts`, `src/lib/games.ts`, `src/lib/extensions.ts`, `src/lib/home.ts`, `src/lib/library.ts`, and their `*.test.ts`
- Source of truth: `assets/js/b.settings.data.js`, `b.browser.url.js`, `b.announcements.data.js`, `b.games.data.js`, `b.extensions.js`, `b.index.js`, and their `*.test.js`

**Interfaces (Produces):**
- `settings.ts`: everything `b.settings.data.js` exports, as named exports with the same names (`SETTINGS_KEY`, `LEGACY_THEME_KEY`, `THEMES`, `CUSTOM_THEME`, `APPEARANCES`, `FONTS`, `UI_SCALES`, `LAUNCH_MODES`, `CLOAK_PRESETS`, `SEARCH_ENGINE_NAMES`, `BACKGROUND_UPLOAD`, `BACKGROUND_DIM_MAX`, `DEFAULT_SETTINGS`, `sanitizeSettings`, `loadSettings`, `saveSettings`, `findCloakPreset`, `fontStylesheetUrl`, `formatKeyCombo`, `matchesKeyCombo`, `isValidWispUrl`), plus `type Settings = typeof DEFAULT_SETTINGS & { v: 2; railPinned: boolean }`.
- `browser-url.ts`: the same names `b.browser.url.js` exports.
- `announcements.ts`: `normalizeAnnouncements`, `unseenEntries`, `formatAnnounceDate`, with types `Announcements`, `AnnounceEntry`, `AnnounceBanner`.
- `games.ts`: `type Game = { id: string; name: string; path: string; img?: string; webportUrl?: string; source: "games" | "webports" }`, `gameLabel`, `gameStandaloneHtml`, `gameLauncherHtml`, `gameLauncherFileName`, `summarize`, `createLoadTracker`, `loadLocalGames(): Promise<Game[]>` (fetches `asset("assets/json/games.json")`), `loadWebports(): Promise<Game[]>` (ports the webports fetch and mapping from `b.games.js`). `openDirectGame`/`closeDirectGame` are **not** ported; the GamePlayer replaces them.
- `extensions.ts`: `STATE_KEY`, `ensureBundled`, `labelFor`, `readState`, `sha256Hex` (same signatures, dependencies injected as today).
- `home.ts`: `SEARCH_SPLASHES`, `pickSplashText(random?: () => number): string`.
- `library.ts`: `type RecentItem = { kind: "game" | "movie" | "tv" | "manga"; id: string; title: string; image?: string; at: number }`, `toggleFavorite(ids: string[], id: string): string[]`, `addRecent(list: RecentItem[], item: Omit<RecentItem, "at">, now?: number): RecentItem[]` (dedupe by kind+id, newest first, max 12), `orderGamesForRail(games: Game[], favorites: string[], recents: RecentItem[], query: string): { favorites: Game[]; recents: Game[]; rest: Game[] }` (filters case-insensitively on name; favourites keep their saved order; recents include only games that aren't favourites; rest is alphabetical and excludes both).

- [ ] **Step 1: Port each existing test file to vitest first**

For each `assets/js/b.<x>.test.js`, create `src/lib/<x>.test.ts` with the same cases. Replace `require("./b.x.js")` with ES imports from the new module, and `assert.equal`/`deepEqual` with `expect(...).toBe/toEqual`. Keep every case. Run `npx vitest run src/lib`. Expected: FAIL (modules missing).

- [ ] **Step 2: Add the new settings tests**

```ts
// in src/lib/settings.test.ts
import { DEFAULT_SETTINGS, FONTS, loadSettings, sanitizeSettings } from "./settings";

describe("v2 settings", () => {
  it("defaults to figtree and an unpinned rail", () => {
    expect(DEFAULT_SETTINGS.font).toBe("figtree");
    expect(DEFAULT_SETTINGS.railPinned).toBe(false);
    expect(FONTS.find((f) => f.id === "figtree")?.google).toBe("Figtree:wght@400;500;600;700");
  });
  it("moves the old lexend default to figtree once", () => {
    const store = new Map([["breeze_settings", JSON.stringify({ font: "lexend" })]]);
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(loadSettings(storage).font).toBe("figtree");
  });
  it("keeps lexend when it was chosen after the migration", () => {
    expect(sanitizeSettings({ v: 2, font: "lexend" }).font).toBe("lexend");
  });
  it("coerces railPinned to a boolean", () => {
    expect(sanitizeSettings({ railPinned: "yes" }).railPinned).toBe(false);
    expect(sanitizeSettings({ railPinned: true }).railPinned).toBe(true);
  });
});
```

Check `loadSettings`'s real signature in `b.settings.data.js` and match it (it takes the storage object). The migration runs inside `sanitizeSettings`: when the input has no `v` (or `v < 2`) and `font === "lexend"`, set `font = "figtree"`. Always output `v: 2`.

- [ ] **Step 3: Add the library tests**

```ts
// src/lib/library.test.ts
import { addRecent, orderGamesForRail, toggleFavorite } from "./library";
const g = (id: string, name: string) => ({ id, name, path: id, source: "games" as const });

it("toggles favourites", () => {
  expect(toggleFavorite([], "a")).toEqual(["a"]);
  expect(toggleFavorite(["a", "b"], "a")).toEqual(["b"]);
});
it("keeps 12 recents, newest first, without duplicates", () => {
  let list: any[] = [];
  for (let i = 0; i < 14; i++) list = addRecent(list, { kind: "game", id: String(i), title: String(i) }, i);
  list = addRecent(list, { kind: "game", id: "5", title: "5" }, 99);
  expect(list).toHaveLength(12);
  expect(list[0].id).toBe("5");
  expect(list.filter((r) => r.id === "5")).toHaveLength(1);
});
it("orders rail games: favourites, then recents, then the rest alphabetically", () => {
  const games = [g("c", "Cookie"), g("a", "Apple"), g("b", "Bloons"), g("d", "Dash")];
  const out = orderGamesForRail(games, ["d"], [{ kind: "game", id: "b", title: "Bloons", at: 1 }], "");
  expect(out.favorites.map((x) => x.id)).toEqual(["d"]);
  expect(out.recents.map((x) => x.id)).toEqual(["b"]);
  expect(out.rest.map((x) => x.id)).toEqual(["a", "c"]);
  expect(orderGamesForRail(games, ["d"], [], "oo").rest.map((x) => x.id)).toEqual(["c"]);
});
```

- [ ] **Step 4: Implement the modules**

Port each file line-for-line into typed ES modules: drop the `module.exports`/`window.*` tails and keep the comments. In `settings.ts`, add `{ id: "figtree", label: "Figtree", family: '"Figtree"', google: "Figtree:wght@400;500;600;700" }` as the **first** entry of `FONTS`, and add `railPinned: false` and `v: 2` to `DEFAULT_SETTINGS`. Change the `conduit-itc` stylesheet path to the relative `assets/fonts/conduit-itc/conduit-itc.css` (no leading slash). Implement `library.ts` from the interface above.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/lib && npx tsc --noEmit`. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib
git commit -m "Port the pure settings, url, announcements, games and extensions logic to TypeScript"
```

---

### Task 3: Tokens, base styles, icon sprite additions and UI primitives

**Files:**
- Modify: `scripts/build-icons.mjs` (add `heart`, `chevron-right`, `menu`, `discord`), then regenerate `assets/icons/hugeicons/sprite.svg` with `npm run build:icons`
- Modify: `assets/css/colors/default.css` (aqua default accent)
- Create: `src/styles/tokens.css`, `src/styles/base.css`
- Create: `src/ui/Icon.tsx`, `Button.tsx`, `IconButton.tsx`, `Segmented.tsx`, `Switch.tsx`, `Select.tsx`, `TextField.tsx`, `Range.tsx`, `Dialog.tsx`, `Keycap.tsx`, `ui.css`, `select-logic.ts`, `select-logic.test.ts`

**Interfaces (Produces):**
- `<Icon name: IconName; size?: number; className?: string />`, where `IconName` is a string union of the sprite ids. It renders `<svg class="icon" aria-hidden><use href={asset("assets/icons/hugeicons/sprite.svg") + "#" + name}/></svg>`. `search` is outlined, so `.icon-search { fill:none; stroke:currentColor }` is applied automatically when `name === "search"`.
- `<Button variant?: "primary" | "ghost" | "plain"; icon?: IconName; …ButtonHTMLAttributes>`
- `<IconButton icon label …>` (`label` becomes both `aria-label` and `title`)
- `<Segmented<T extends string> value: T; options: {value: T; label: string}[]; onChange(v: T); label: string>` (radiogroup semantics, arrow keys)
- `<Switch checked onChange label>` (`role="switch"`)
- `<Select<T> value: T; options: {value: T; label: string}[]; onChange; label; id?>`: a custom listbox ported from `b.dropdown.js`, menu portaled to `#overlay-root`, keyboard via `nextIndex`
- `<TextField …InputHTMLAttributes; icon?: IconName>`, `<Range …>`, `<Keycap>{children}</Keycap>`
- `<Dialog open onClose title children width?>`, portaled to `#overlay-root`, with focus trap, Escape to close, focus returned on close, and the scrim
- `select-logic.ts`: `nextIndex(current: number, count: number, key: string): number` (ported from `b.dropdown.js` with its test)

- [ ] **Step 1: Write `src/styles/tokens.css`** exactly as in the spec's Visual system table, plus the following:

```css
:root {
  --font: "Figtree", system-ui, sans-serif;
  --fs-xs: 12.5px; --fs-sm: 13px; --fs-md: 14px; --fs-lg: 15px; --fs-xl: 22px; --fs-hero: 46px;
  --r-key: 6px; --r-ctl: 10px; --r-card: 12px;
  --rail-w: 64px; --rail-open-w: 268px;
  --ease: cubic-bezier(.2, 0, 0, 1); --t-rail: 240ms; --t-panel: 280ms; --t-fast: 120ms;
  --shadow-rail: 12px 0 40px -12px rgba(0,0,0,.6);
  --shadow-pop: 0 16px 40px -12px rgba(0,0,0,.55);
  --scrim: rgba(5,6,8,.55);
}
:root, :root[data-appearance="dark"] { /* dark set from the spec table */ }
:root[data-appearance="light"] { /* light set from the spec table */ }
html.no-motion { --t-rail: 0ms; --t-panel: 0ms; }
```

The accent tokens (`--accent`, `--on-accent`) keep coming from `assets/css/colors/<id>.css` and the custom-accent block that `b.appearance.js` writes. Update `colors/default.css` to dark `--accent: #78d9cf; --on-accent: #06201d;` and light `--accent: #1f8f84; --on-accent: #ffffff;`. Update the `default` swatch in `src/lib/settings.ts` `THEMES` to `["#78d9cf", "#1f8f84"]`.

- [ ] **Step 2: Write `src/styles/base.css`**: box-sizing reset, `html, body { background: var(--ground); color: var(--text); font: var(--fs-md)/1.45 var(--font); }`, `html.glass` translucency variables (`--rail` and `--raise` become 70% mixes and gain `backdrop-filter: blur(18px)` on `.glass-surface`), `::selection` in the accent, `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` with no ring on mouse focus, thin scrollbars (`scrollbar-width: thin; scrollbar-color: var(--line-2) transparent`), `font-variant-numeric: tabular-nums` on `.num`, and `@media (prefers-reduced-motion: reduce)` mirroring `html.no-motion`.

- [ ] **Step 3: Add the sprite icons.** In `scripts/build-icons.mjs`, add filled Hugeicons paths for `heart` (already present, so verify it), `chevron-right` (the mirror of `chevron-down`, rotated −90°; write the path, not a transform), `menu` (three rounded bars, filled), and `discord` (move the Discord path from `legacy.html` into the sprite). Run `npm run build:icons`, then `grep -o 'id="[^"]*"' assets/icons/hugeicons/sprite.svg` and confirm the four ids appear.

- [ ] **Step 4: Port the `nextIndex` test** from `assets/js/b.dropdown.test.js` into `src/ui/select-logic.test.ts`. Run it and see it fail, implement `select-logic.ts`, and see it pass.

- [ ] **Step 5: Implement the primitives** in `src/ui/`, with styles in `ui.css` (imported by each component). Sizes: controls are 36px tall (32px for small), radii are `--r-ctl`, the primary button is an accent fill with `--on-accent` text, and ghost is `--raise`. The Segmented thumb is `--raise-2` on a `--ground` track with a 3px inset. Switch is a 34×20 track (accent when on) with a 16px knob. Select's menu is `--raise`, has `--shadow-pop`, is max 300px tall and scrolls, and shows the selected option with an accent check (`<Icon name="check"/>`).

- [ ] **Step 6: Verify.** Run `npx tsc --noEmit && npx vitest run`. Temporarily render every primitive in `App.tsx` (light and dark via `document.documentElement.dataset.appearance`) and check them in the browser at http://localhost:5173. Remove the gallery before committing.

- [ ] **Step 7: Commit**

```bash
git add scripts/build-icons.mjs assets/icons assets/css/colors/default.css src
git commit -m "Add design tokens, base styles, sprite icons and UI primitives"
```

---

### Task 4: Stores and settings side effects

**Files:**
- Create: `src/stores/createStore.ts`, `src/stores/settings.ts`, `src/stores/library.ts`, `src/stores/ui.ts`, `src/app/applySettings.ts`, `src/lib/background.ts`, and tests `src/stores/settings.test.ts`, `src/stores/library.test.ts`, `src/stores/ui.test.ts`
- Source of truth: `assets/js/b.settings.js` (`apply()` and its helpers), `assets/js/b.background.js`

**Interfaces (Produces):**
- `createStore<T>(initial: T)` returns `{ get(): T; set(next: T | ((s: T) => T)): void; subscribe(fn): () => void; use<U>(select: (s: T) => U): U }`, where `use` wraps `useSyncExternalStore`.
- `settingsStore`, `useSettings(): Settings`, `updateSettings(patch: Partial<Settings>): void` (sanitizes, saves to `localStorage`, mirrors `breeze:theme` like `saveSettings` does, and notifies). It also listens to the `storage` event to stay in sync across tabs.
- `libraryStore`, `useFavorites(): string[]`, `useRecents(): RecentItem[]`, `toggleFavoriteGame(id)`, `recordRecent(item)`. These persist to `breeze_favorites` / `breeze_recent`.
- `uiStore` with state `{ railOpen: boolean; railPanel: "main" | "games"; gamePlayer: Game | null; moviePlayer: MoviePlayerRequest | null; whatsNewOpen: boolean }` and actions `openRail(panel?)`, `closeRail()`, `setRailPanel(p)`, `openGame(game)`, `closeGame()`, `openMovie(req)`, `closeMovie()`, `setWhatsNew(open)`. Define `MoviePlayerRequest = { type: "movie" | "tv"; id: number; title: string; season?: number; episode?: number }`.
- `applySettings(s: Settings, prev?: Settings): void` is idempotent DOM application: cloak title and icon (`link[rel=icon]`), accent `#colorlink` href (`assets/css/colors/<id>.css`) or the custom accent via `appearance()?.sync()`, appearance sync, font (inject or replace `link#font-link` from `fontStylesheetUrl`, set `--font`), UI scale (`html` font-size percent), `html.no-motion` when animations are off, `html.glass`, `glyphs()?.set(s.disguiseText)`, `html.has-grid` when `showGrid`, and the background via `background.apply(s)`.
- `background.ts`: `applyBackground(s: Settings): Promise<void>`, `saveUpload(file: File): Promise<void>`, `clearUpload(): Promise<void>` (port of `b.background.js`). It paints `#backdrop` (an element App renders), sets `--backdrop-dim` and toggles `html.has-backdrop`.

- [ ] **Step 1: Write failing tests**

```ts
// src/stores/settings.test.ts
import { settingsStore, updateSettings } from "./settings";
it("persists patches in the existing format", () => {
  updateSettings({ panicUrl: "https://example.org" });
  const saved = JSON.parse(localStorage.getItem("breeze_settings")!);
  expect(saved.panicUrl).toBe("https://example.org");
  expect(saved.v).toBe(2);
  expect(settingsStore.get().panicUrl).toBe("https://example.org");
});
it("sanitizes bad values instead of saving them", () => {
  updateSettings({ backgroundDim: 500 as any });
  expect(settingsStore.get().backgroundDim).toBe(90);
});
```

```ts
// src/stores/library.test.ts
import { libraryStore, recordRecent, toggleFavoriteGame } from "./library";
it("saves favourites and recents", () => {
  toggleFavoriteGame("retro-bowl");
  recordRecent({ kind: "game", id: "retro-bowl", title: "Retro Bowl" });
  expect(JSON.parse(localStorage.getItem("breeze_favorites")!)).toEqual(["retro-bowl"]);
  expect(JSON.parse(localStorage.getItem("breeze_recent")!)[0].id).toBe("retro-bowl");
  expect(libraryStore.get().favorites).toEqual(["retro-bowl"]);
});
```

```ts
// src/stores/ui.test.ts
import { uiStore, openRail, closeRail, setRailPanel } from "./ui";
it("returns to the main panel when the rail closes", () => {
  openRail("games");
  expect(uiStore.get()).toMatchObject({ railOpen: true, railPanel: "games" });
  closeRail();
  expect(uiStore.get()).toMatchObject({ railOpen: false, railPanel: "main" });
});
```

Run them and see them fail. Because stores read storage when they are created, export a `resetForTests()` from each store and call it in `src/test/setup.ts` after clearing storage.

- [ ] **Step 2: Implement** the stores and `applySettings.ts`, porting `apply()` from `b.settings.js` faithfully. Where the old code read `.grid`, the new code toggles `html.has-grid` instead. Keep the comment explaining why disguise text is set before paint by the head script.

- [ ] **Step 3: Run** `npx vitest run src/stores && npx tsc --noEmit`. Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/stores src/app/applySettings.ts src/lib/background.ts src/test/setup.ts
git commit -m "Add settings, library and UI stores and the settings side effects"
```

---

### Task 5: Hash router, shell and the rail

**Files:**
- Create: `src/pages/browser/store.ts` (stub: `export function openInBrowser(_input?: string) { navigate({ name: "browser" }); }` and `export function useBrowserTabCount() { return 0; }`; Task 8 replaces it), `src/app/router.ts`, `src/app/router.test.ts`, `src/app/Shell.tsx`, `src/app/Shell.css`, `src/rail/Rail.tsx`, `src/rail/RailMain.tsx`, `src/rail/RailGames.tsx`, `src/rail/QuickActions.tsx`, `src/rail/useRailIntent.ts`, `src/rail/rail.css`, `src/rail/VirtualList.tsx`
- Modify: `src/app/App.tsx`

**Interfaces:**
- Consumes: `uiStore` actions, `useSettings` (`railPinned`), `useFavorites`, `useRecents`, `orderGamesForRail`, `loadLocalGames`, `openGame`, `Icon`, `asset`.
- Produces:
  - `type Route = { name: "home" } | { name: "games" } | { name: "movies"; type?: "movie" | "tv"; id?: string } | { name: "manga"; source?: "dex" | "pill"; id?: string; chapter?: string } | { name: "browser" } | { name: "settings"; section: SettingsSection }`
  - `type SettingsSection = "general" | "appearance" | "cloaking" | "panic" | "proxy" | "credits"`
  - `parseRoute(hash: string): Route` (unknown routes go to home; `#/settings` defaults to `general`)
  - `formatRoute(r: Route): string`
  - `navigate(r: Route): void` (sets `location.hash`)
  - `useRoute(): Route`
  - `useGamesCatalog(): { games: Game[]; status: "loading" | "ready" | "error" }` in `src/pages/games/useGames.ts`. It is created **here** because the rail needs it, and Task 7 extends it with webports.
  - `<Shell>{page}</Shell>`

- [ ] **Step 1: Router tests**

```ts
// src/app/router.test.ts
import { formatRoute, parseRoute } from "./router";
it.each([
  ["", { name: "home" }],
  ["#/", { name: "home" }],
  ["#/games", { name: "games" }],
  ["#/movies/tv/1399", { name: "movies", type: "tv", id: "1399" }],
  ["#/manga/pill/123-one-piece/5", { name: "manga", source: "pill", id: "123-one-piece", chapter: "5" }],
  ["#/settings", { name: "settings", section: "general" }],
  ["#/settings/panic", { name: "settings", section: "panic" }],
  ["#/nope", { name: "home" }],
])("parses %s", (hash, route) => expect(parseRoute(hash)).toEqual(route));
it("round-trips", () => {
  for (const h of ["#/games", "#/movies/movie/27205", "#/settings/proxy", "#/browser"]) expect(formatRoute(parseRoute(h))).toBe(h);
});
```

Run it and see it fail. Implement `router.ts` (with `useRoute` via `useSyncExternalStore` on `hashchange`, and `encodeURIComponent` on segments). Run it and see it pass.

- [ ] **Step 2: Rail intent hook.** `useRailIntent(ref)` returns handlers. `pointerenter` opens after 80ms; `pointerleave` closes after 200ms unless focus is inside the rail; `focusin` opens immediately; `focusout` closes when focus leaves the rail; Escape closes and returns focus to the collapsed item; a click on the rail background or the mark toggles. While `railPinned`, the rail never closes. Choosing a destination closes the rail (unless pinned).

- [ ] **Step 3: Build the rail** to match `/tmp/imp-out/rail-*.png` from the design round and the spec's "The rail" section, which is authoritative:
  - **Structure:** `<nav class="rail" aria-label="breeze">` holds `.rail-panels` with two `.rail-panel`s side by side (`transform: translateX(0 | -100%)`, `--t-panel`), then `.rail-bottom` (QuickActions + brand row).
  - **Collapsed:** item labels have `opacity: 0` and the width is `--rail-w`. Open: `--rail-open-w`, `--shadow-rail`, labels at `opacity: 1`. Widths transition with `--t-rail var(--ease)`.
  - **Main panel:** Home, Games (with a `chevron-right` that shows only when open), Movies & TV, Manga, Browser (with "N tabs" from the browser store; it reads `0` until Task 8), then a divider, then a "Favourites" label (visible only when open) and up to 5 favourite games as rows with 22px covers. The active route item uses `--raise-2` and the accent icon colour.
  - **Games panel:** a Back row, then `<TextField icon="search" placeholder={`Filter ${n} games`}>` autofocused when the panel opens, then the favourites, recents and rest groups from `orderGamesForRail`. Each row is a 22px cover plus the name, and a heart `IconButton` appears on row hover or focus. Favourite rows carry the `.is-fav` 90° accent fade at 14% alpha. Use `VirtualList` (fixed 42px rows with a 2px gap, rendering only the visible window plus 6 rows of overscan) for the combined list. The list container has the bottom mask (`mask-image: linear-gradient(#000 calc(100% - 56px), transparent)`). Clicking a row calls `openGame(game)` and `recordRecent`.
  - **QuickActions** (visible when open): What's new (`bell`, plus a 6px accent dot when there are unseen entries, which Task 12 wires; until then use a prop defaulting to `false`), Appearance (`palette` → `navigate({ name: "settings", section: "appearance" })`), Settings (`settings`).
  - **Brand row:** a 26px `fav.webp` plus "breeze" and the version from `assets/json/announcements.json`'s newest entry (it shows the fallback `"1.1.0"` until loaded).
  - **Scrim:** a sibling element `.rail-scrim`, shown when open and not pinned, with `backdrop-filter: blur(6px)` only when `html:not(.no-motion)`. Clicking it closes the rail.
  - **Pinned:** the shell's content area gets `padding-left: var(--rail-open-w)` and there is no scrim.
  - **Below 720px:** a `.topbar` (52px: mark plus a `menu` IconButton) replaces the collapsed rail, and the rail is a drawer (it slides from `translateX(-100%)`).
  - **Keyboard:** ArrowUp/ArrowDown move focus between `.rail-item`s in the visible panel; `]` on a row with a chevron opens its panel and `[` goes back.

- [ ] **Step 4: Shell and App.** `Shell` renders `<div id="backdrop"/>`, the rail, the scrim and `<div class="content">` (left padding `--rail-w`, full height, scrolls independently, with an announcement banner slot at the top). `App` reads the route and renders a placeholder page component per route (`<h1>` with the section name) inside `Shell`. It also runs `applySettings` in an effect on every settings change.

- [ ] **Step 5: Verify in the browser** at 1440×900, 1366×768 and 390×844:
  1. Hover opens the rail and leaving closes it.
  2. Tab into the rail opens it, and Escape closes it.
  3. Games → the filter works, hearting moves a game into Favourites and onto the collapsed rail, and the list scrolls smoothly.
  4. Pinned (set `railPinned` through `updateSettings` from the console) shifts the content.
  5. The drawer works on a phone.

  Then run `npx tsc --noEmit && npx vitest run`.

- [ ] **Step 6: Commit**

```bash
git add src
git commit -m "Add the hash router, shell and expanding rail with the games panel"
```

---

### Task 6: Home page

**Files:**
- Create: `src/pages/home/Home.tsx`, `src/pages/home/home.css`
- Source of truth: `legacy.html` `#home-view` template, `assets/js/b.index.js`, `assets/js/b.browser.js` (`navigateFromHome`, `renderHome`)

**Interfaces:**
- Consumes: `pickSplashText`, `useSettings` (`searchEngine`), `resolveUrl`/`SEARCH_ENGINES` from `browser-url.ts`, `navigate`.
- Produces: `<Home onNavigate?: (input: string) => void />`. With no `onNavigate` (the main page), submitting calls `openInBrowser(input)` from `src/pages/browser/store.ts`. This is the Task 5 stub until Task 8 replaces it. Inside an internal browser tab, the tab passes its own `onNavigate`.

- [ ] **Step 1: Build `Home`** per the spec and `/tmp/imp-out/rail-closed.png`:
  - A centred column 236px from the top (scaled with `min(236px, 26vh)`): the 36px mark plus "breeze" at `--fs-hero`, weight 700, tracking −0.035em.
  - The search `<form role="search">`: 600px wide (max 100% − 48px), 52px tall, `--raise` fill, a `--line-2` border, radius `--r-card`, a search icon, an input whose placeholder is `pickSplashText()` (chosen once per mount), and a `<Keycap>/</Keycap>` hint. `/` anywhere on the page (when not typing in a field) focuses the search.
  - Shortcuts: the four existing links (GeForce, YouTube, TikTok, Discord) as 84px tiles with a 44px round `--raise` favicon disc and a 12.5px label.
  - `html.has-grid .home` draws a faint dot grid (`radial-gradient(var(--line) 1px, transparent 1px) 0 0/24px 24px`), masked to fade at the edges.

- [ ] **Step 2: Verify.** In the browser at the three sizes, with Disguise text on and off, typing a query and pressing Enter navigates to `#/browser`. `npx tsc --noEmit`.

- [ ] **Step 3: Commit**

```bash
git add src/pages/home src/app/App.tsx
git commit -m "Add the home page"
```

---

### Task 7: Games page and game player

**Files:**
- Create: `src/pages/games/GamesPage.tsx`, `GameCard.tsx`, `games.css`, `src/overlays/GamePlayer.tsx`, `src/overlays/game-player.css`
- Modify: `src/pages/games/useGames.ts` (add webports and source switching)
- Source of truth: `assets/js/b.games.js`, `assets/js/b.games.data.js`, the `legacy.html` direct-game-player markup

**Interfaces:**
- Consumes: `loadLocalGames`, `loadWebports`, `gameStandaloneHtml`, `gameLauncherHtml`, `gameLauncherFileName`, `useFavorites`, `toggleFavoriteGame`, `recordRecent`, `uiStore.openGame/closeGame`, `proxyFrame(iframe, url)` from `src/pages/browser/engine.ts` (Task 8; until then the player uses the direct iframe path for every game and webports show "Opens once the browser engine lands"), `breezeApi`, `config`.
- Produces: `useGamesCatalog(source?: "games" | "webports")`, and `<GamePlayer/>`, mounted once in `App` and showing when `uiStore.gamePlayer` is set.

- [ ] **Step 1: Games page** per `/tmp/imp-out/shell-games.png` (content area only):
  - Header row: an `h1` "Games" at `--fs-xl`/700, the count as a `.num` in `--text-3`, then right-aligned the `Segmented` (Library/Webports) and a 280px `TextField` with the search icon (`placeholder="Search games"`).
  - The grid: `repeat(auto-fill, minmax(150px, 1fr))` with a 20px/14px gap.
  - `GameCard`: a button with a 1:1 cover (radius `--r-card`, `object-fit: cover`, `loading="lazy"`, `decoding="async"`) and its name. Hover or focus shows a 2px accent outline at 2px offset, and a heart `IconButton` sits in the top-right corner of the cover (only on hover or focus, or always when favourited).
  - The status line ports `summarize`/`createLoadTracker` behaviour (loading, empty search result "No games match “…”", load error with retry).
  - The source choice persists exactly as `b.games.js` did (check whether it stored one; if not, it doesn't).

- [ ] **Step 2: GamePlayer**, portaled to `#overlay-root`:
  - A full-window dark layer with a 48px top bar: the title, a favourite toggle, Download (`download`), Fullscreen (`maximize`), and Close (`x`, also Escape).
  - The iframe below takes the full remaining height with the same `allow`/`sandbox` attributes as `legacy.html`.
  - While open, set `inert` on `#root` and remove it on close.
  - Load path: ported from `openGame` in `b.games.js`. Local games use `breezeApi("/games/" + path)` as a direct `src`. Webports, and local games when `config().api` is non-empty, use `proxyFrame`.
  - Download: ported from `b.games.js` (`:221-239`), including the launcher fallback.
  - Opening calls `recordRecent({ kind: "game", id, title: name, image: img })`.

- [ ] **Step 3: Verify** in the browser: the grid at three widths, search, the source switch, a local game playing, download producing an `.html` file, Escape closing the player, and favourites syncing with the rail. `npx tsc --noEmit && npx vitest run`.

- [ ] **Step 4: Commit**

```bash
git add src
git commit -m "Add the games page and the game player"
```

---

### Task 7b: Visual system pass (approved design)

The user approved a revised visual system on 2026-10-20. Read the spec's **Visual system** section, which was rewritten, and the reference renders in `.superpowers/sdd/2026-10-20-react-port-redesign/design-refs/v5/` (`v5.png`, `v5-open.png`, and `v5.html` with the exact CSS). Bring everything built so far onto it. No new features.

**Files:**
- Modify: `src/styles/tokens.css`, `src/styles/base.css`, `assets/css/colors/default.css`, `src/lib/settings.ts` (+ tests), `assets/js/b.settings.data.js` (default swatch, only if `b.themes.test.js` needs it), `src/ui/*.css` / `ui.css`, `src/rail/*` (+ tests), `src/app/Shell.css`, `src/pages/home/*` (+ tests), `src/overlays/GamePlayer*`, `index.html` (font link)
- Create: `src/pages/home/Widgets.tsx` (+ test)

**Interfaces:**
- Consumes: everything from Tasks 1–7. `useRecents()` and `RecentItem` from the library store, `uiStore.setWhatsNew(open)`, and the newest entry of `assets/json/announcements.json`, already loaded by the rail brand row.
- Produces: unchanged public interfaces. The token *names* stay, so components keep working, and the values change. If you add legacy names (`--card`, `--card-hover`, `--bg-4`, `--text-bright`, `--text-muted`, `--r-pill`, `--r-md`, `--r-lg`), alias them rather than duplicating values.

- [ ] **Step 1: Settings defaults.**
  1. `DEFAULT_SETTINGS.font` goes back to `"lexend"`. Remove the lexend→figtree migration. `v` stays `2`, `railPinned` stays.
  2. Keep `figtree` in `FONTS` as an option, but not first: restore the legacy order and put figtree at the end.
  3. Restore the `default` theme swatch to the legacy `["#ffffff", "#111111"]`.
  4. Update the tests: the migration tests are replaced by a test that a saved `lexend` stays `lexend` and the default is `lexend`.
- [ ] **Step 2: Default accent.** Restore `assets/css/colors/default.css` to the legacy values: dark `#ffffff` / `#0a0a0a`, light `#111111` / `#ffffff`. Get the original from `git show 930c17f:assets/css/colors/default.css`. Keep `b.themes.test.js` green.
- [ ] **Step 3: Tokens.** Set the dark values from the spec (`#000` ground, `#070707` card, `#0e0e0e` hover, `#101010` keycap, `#050505` panel, the text set) and the legacy radii (pill, 16, 22). Light mode takes the legacy light values from `assets/css/index.css`. The font stack defaults to Lexend, and `index.html` loads `Lexend:wght@300;400;500;600;700` instead of Figtree. The grid becomes 14px cells at `rgba(255,255,255,.018)` across the full screen, behind everything, when `html.has-grid` is set.
- [ ] **Step 4: Rail.** Restyle the rail to `v5.png` / `v5-open.png` exactly:
  - Collapsed: a 44px floating panel inset 8px, `#050505`, radius 16, a 1px edge, 6px padding, 32px rows, 15px icons, 20px round covers, a white active pill with dark icon ink, the logo at the top, and discord / bell / settings at the bottom.
  - Open: 248px, radius 22, the brand row, lowercase labels, a full-width white active pill, the "favourites" label, quick actions as three equal `--card` pills, and the scrim with 6px blur.
  - Labels are lowercase: "home", "games", "movies & tv", "manga", "browser", "favourites".
  - Keep every behaviour and test from Tasks 5 and 7 (intent timings, keyboard, the games panel with the Library/Webports switch, filter and hearts, pinned, the narrow drawer). Update the class names and tests only where markup changed.
  - The games panel inside the open panel uses the same row language: 32–38px rows, 20px round covers, a white pill for selection or hover focus, and a pill-shaped filter field on `--card`.
- [ ] **Step 5: Home.** Match `v5.png`:
  - the wordmark at 50px / 700 / −0.04em;
  - a 500px pill search on `--card` with `--elev-1` and an "Enter" keycap pill (replacing "/"; the `/` shortcut still works);
  - 72×80 radius-16 tiles on `--card`;
  - the vertical position as in the reference.
  - **Add `Widgets`**, a radius-22 `--card` row 56px below the tiles:
    - a clock: lowercase weekday and date, a large time that updates each minute, honouring the locale's 12/24h format;
    - **jump back in**: the newest recent item with its cover, title and a relative "played …" time. Clicking it reopens the game, movie or manga. Hidden when there are no recents.
    - **what's new**: the newest version and title as a `--bg-4` pill, which opens the what's new dialog through `uiStore.setWhatsNew(true)`.
  - Test that the widgets render, hide jump back in when there are no recents, and that what's new calls `setWhatsNew`.
- [ ] **Step 6: Primitives and the game player.** Bring the `src/ui` primitives to the legacy shapes:
  - Segmented: a pill track with an accent-filled pill thumb (the legacy settings segmented).
  - Switch: accent track.
  - Buttons and keycaps: pills.
  - Select: legacy dropdown shape.
  - Dialog: radius 22.

  Restyle the game player's top bar in the same language (round `--card` icon buttons, title in `--text-bright`).
- [ ] **Step 7: Verify.**
  1. Screenshot `#/` collapsed and with the rail open at 1440×900, and compare against `v5.png` / `v5-open.png` until they match.
  2. Check 1366×768, 390×844 and light mode.
  3. Run `npx tsc --noEmit && npx vitest run && npm run test:node`.
- [ ] **Step 8: Commit**

```bash
git add src index.html assets/css/colors/default.css assets/js/b.settings.data.js
git commit -m "Move the shell, rail, home and game player onto the approved breeze design"
```

---

### Task 8: Browser engine and browser page

**Files:**
- Create: `src/pages/browser/engine.ts`, `src/pages/browser/store.ts` (replace the stub), `BrowserPage.tsx`, `Toolbar.tsx`, `TabList.tsx`, `TabFrame.tsx`, `ExtensionPopup.tsx`, `browser.css`, `src/pages/browser/store.test.ts`
- Source of truth: `assets/js/b.browser.js` (all of it), `src/lib/browser-url.ts`, `src/lib/extensions.ts`

**Interfaces:**
- Produces:
  - `engine.ts`: `ensureEngine(): Promise<Engine>`. This lazily runs the bootstrap from `b.browser.js:111-153` and the Sapphire/extension install (`:227-249`): SW registration at `asset("sw.js")` with scope `"./"`, then `import(/* @vite-ignore */ asset("assets/vendor/scramjet-utils.mjs"))`, then `await config().ready`, then epoxy at `asset("assets/vendor/epoxy-transport.mjs")` with the wisp from `resolveWispServer`, then `new window.$scramjetController.Controller(...)`, then Sapphire. The `Engine` type is `{ controller; sapphire | null; createFrame(iframe, tabId): Frame; proxyFrame(iframe, url): void }`. The frame plugins (HistoryUrlFix, KeyRelay, UrlWatcher, CatchEscapedLinks, `sapphire.createPlugin(tabId)`) are ported verbatim. KeyRelay forwards to `handlePanicKey(event)` from `src/app/useDocumentBehaviours.ts` (Task 11). Until then, use a stub `export function handlePanicKey(_e: KeyboardEvent) { return false; }` in that file.
  - `store.ts`: `browserStore` with state `{ tabs: Tab[]; activeId: string | null; collapsed: boolean; loading: Record<string, boolean>; error: { tabId: string; message: string } | null }`, where `Tab = { id: string; url: string; title: string; favicon: string; isInternal: boolean; nav: number }`. Actions: `openInBrowser(input?: string)` (opens a new tab with the resolved URL, or `breeze://home`, and navigates to `#/browser`), `newTab()`, `closeTab(id)`, `activate(id)`, `go(id, input)` (resolves with `resolveUrl` and the settings search engine, and bumps `nav`), `back()`, `forward()`, `reload()`, `setCollapsed(b)` (persists `breeze_browser_collapsed`), `updateTab(id, patch)` (used by the UrlWatcher plugin), and `setError`.
  - `<BrowserPage/>` stays mounted once the browser has been opened (App keeps it in the tree and hides it with `hidden` when the route isn't `browser`).
  - `useBrowserTabCount(): number` for the rail.
- Consumes: `Home` (internal tabs render `<Home onNavigate={(input) => go(tab.id, input)}/>`), `useSettings`, `Icon`/`IconButton`, `TextField`.

- [ ] **Step 1: Store tests** (pure state transitions, no engine):

```ts
// src/pages/browser/store.test.ts
import { browserStore, closeTab, go, newTab, openInBrowser } from "./store";
it("opens home in a new tab by default", () => {
  openInBrowser();
  const s = browserStore.get();
  expect(s.tabs).toHaveLength(1);
  expect(s.tabs[0]).toMatchObject({ url: "breeze://home", isInternal: true });
  expect(location.hash).toBe("#/browser");
});
it("resolves searches with the chosen engine and bumps nav", () => {
  newTab();
  const id = browserStore.get().activeId!;
  go(id, "cats");
  const tab = browserStore.get().tabs.find((t) => t.id === id)!;
  expect(tab.url).toMatch(/google\.com\/search\?q=cats/);
  expect(tab.nav).toBe(1);
});
it("activates a neighbour when the active tab closes", () => {
  newTab(); newTab();
  const [a, b] = browserStore.get().tabs;
  closeTab(b!.id);
  expect(browserStore.get().activeId).toBe(a!.id);
});
```

Run them and see them fail, then implement `store.ts` and see them pass. Give the store a `resetForTests()` and register it in the test setup.

- [ ] **Step 2: Port the engine** into `engine.ts`. Keep the comments that explain the scramjet path resolution and why each navigation gets a fresh iframe.

- [ ] **Step 3: Components.**
  - `TabFrame` owns a container `div` ref. In an effect keyed on `tab.nav`, it creates an `<iframe>` imperatively, appends it, and calls `engine.createFrame(iframe, tab.id).go(tab.url)`; on cleanup it removes the iframe.
  - Internal tabs render `<Home>` instead.
  - `Toolbar` and `TabList` reproduce the legacy layout and behaviour, styled with the tokens:
    - The toolbar is 48px: collapse, back, forward and reload `IconButton`s, then an omnibox (`TextField` with a spinner while loading), then the extension buttons, Fullscreen and Close.
    - Close navigates home and keeps the tabs.
    - The tab list is a 220px column on `--rail` with rows like the rail's: favicon, title and close button. It collapses to 56px and has a "New tab" row.
  - `ExtensionPopup` ports the popup shield and `fitPopup`.
  - The error bar ports the retry button.

- [ ] **Step 4: Verify** with the Bun server running:
  1. Home search → the browser opens and a proxied google.com loads.
  2. Tabs open, close and switch.
  3. Back, forward and reload work.
  4. Navigating to `#/games` and back keeps the tabs.
  5. uBlock shows in the extension buttons.
  6. Collapse persists across a reload.

  Then run `npx tsc --noEmit && npx vitest run`.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "Port the proxy browser to React with an imperative frame engine"
```

---

### Task 9: Movies & TV and the movie player

**Files:**
- Create: `src/pages/movies/api.ts`, `MoviesPage.tsx`, `MovieDetail.tsx`, `movies.css`, `src/overlays/MoviePlayer/MoviePlayer.tsx`, `controls.tsx`, `hls.ts`, `player.css`
- Source of truth: `assets/js/b.movies.js` (all 760 lines), `assets/css/movies.css` (for which behaviours exist, not for its look)

**Interfaces:**
- Produces: `api.ts` (`trending(type)`, `search(type, q)`, `details(type, id)`, `stream(type, id, season?, episode?)`, each ported from `b.movies.js`'s fetch helpers using `breezeApi("/api/movies/…")`), `<MoviesPage/>`, `<MovieDetail type id/>`, and `<MoviePlayer/>` (mounted once in App and driven by `uiStore.moviePlayer`).
- Consumes: `uiStore.openMovie/closeMovie`, `recordRecent`, `Segmented`, `TextField`, `Select`, `Icon`.

- [ ] **Step 1: Port the API helpers** with the stale-response `session` guard. Persist `breeze.movies.type` as today.
- [ ] **Step 2: Browse page:**
  - Header: "Movies & TV", a Movies/TV `Segmented`, and search.
  - Grid: `repeat(auto-fill, minmax(150px, 1fr))` of 2:3 posters with the title and year below.
  - States: loading skeleton tiles (flat `--raise` blocks, no shimmer), empty, error with retry.
- [ ] **Step 3: Detail** (`#/movies/:type/:id`):
  - The backdrop at the top 420px, fading into `--ground` (a linear mask).
  - The poster, title (`--fs-xl`), year, runtime or seasons, rating and overview (max 70ch).
  - A Play `Button variant="primary" icon="play"`.
  - For TV, a season `Select` and an episode list (rows with the episode number, name and runtime). Clicking one opens the player.
  - Glass mode keeps the existing "backdrop fades into the frosted page" behaviour.
- [ ] **Step 4: Player**, portaled to `#overlay-root` with `inert` on `#root`:
  - Port the custom player: `hls.js` lazy load, provider fallback order, captions/subtitles, PiP, volume and mute, seek bar, skip ±10s, play/pause, fullscreen, and the keyboard shortcuts.
  - The controls use `Icon`s from the sprite (`play`, `pause`, `skip-back`, `skip-forward`, `subtitles`, `volume-high`, `volume-off`, `pip`, `maximize`, `minimize`, `x`).
  - Remove every document and `fullscreenchange` listener in effect cleanups.
  - Opening calls `recordRecent({ kind: type, id, title, image })`.
- [ ] **Step 5: Verify:**
  1. Trending loads, search works, and the Movies/TV switch persists.
  2. A movie plays (HLS), and seek, volume, subtitles and fullscreen work.
  3. A TV episode plays.
  4. Escape closes the player and no listeners leak (open and close five times, then check `getEventListeners(document)` in Chrome DevTools).

  Then run `npx tsc --noEmit`.
- [ ] **Step 6: Commit**

```bash
git add src
git commit -m "Port movies and TV with the HLS player"
```

---

### Task 10: Manga

**Files:**
- Create: `src/pages/manga/api.ts`, `MangaPage.tsx`, `MangaDetail.tsx`, `MangaReader.tsx`, `manga.css`
- Source of truth: `assets/js/b.manga.js`, `server/manga.ts` and `server/mangapill.ts` (route shapes only)

**Interfaces:**
- Produces: `api.ts` with source-aware functions ported from `b.manga.js`: `latest(source)`, `search(source, q)`, `series(source, id)`, `chapters(source, id)`, `pages(source, chapterId)`, and `imageUrl(src)` (it goes through `breezeApi("/api/manga/img?u=…")` exactly as today). Also `<MangaPage/>`, `<MangaDetail source id/>` and `<MangaReader source id chapter/>`.
- Consumes: `recordRecent`, `Segmented`, `TextField`, `Button`, `navigate`.

- [ ] **Step 1: Port `api.ts`** and persist `breeze.manga.source` (map the stored value to the route's `dex`/`pill`).
- [ ] **Step 2: Browse:**
  - Header "Manga", a MangaDex/MangaPill `Segmented`, and search.
  - A 2:3 cover grid as in Movies, with the same states.
- [ ] **Step 3: Detail:**
  - The cover, title, status/author/tags and description (70ch).
  - A chapter list (rows: "Chapter N", the title and date; newest first; a "Start reading" primary button opens the first chapter).
  - Opening records a recent item with `kind: "manga"`.
- [ ] **Step 4: Reader** (`#/manga/:source/:id/:chapter`):
  - A sticky 48px top bar with Back to the series, the chapter title, and Prev/Next chapter `IconButton`s.
  - Pages stacked vertically at most 900px wide, lazy-loaded, with a loading and an error state per page.
  - Arrow Left/Right go to the previous and next chapter.
- [ ] **Step 5: Verify** both sources: search, a detail page, reading a chapter, and next/prev. `npx tsc --noEmit`.
- [ ] **Step 6: Commit**

```bash
git add src
git commit -m "Port manga browsing and the reader"
```

---

### Task 11: Settings page and document-level behaviours

**Files:**
- Create: `src/pages/settings/SettingsPage.tsx`, `settings.css`, `SettingRow.tsx`, `GeneralSection.tsx`, `AppearanceSection.tsx`, `CloakingSection.tsx`, `PanicSection.tsx`, `ProxySection.tsx`, `CreditsSection.tsx`
- Modify: `src/app/useDocumentBehaviours.ts` (replace the stub)
- Source of truth: `assets/js/b.settings.js` (all of it), the `legacy.html` `#settings` markup (every row, label and description)

**Interfaces:**
- Produces:
  - `handlePanicKey(e: KeyboardEvent): boolean`, which returns `true` when it fired. It reads the settings store and uses `matchesKeyCombo`; when it fires it navigates `window.top` to `panicUrl`, as `panic()` does today.
  - `useDocumentBehaviours()`, mounted once in `App`. It covers the capture-phase keydown for the panic key, `beforeunload` when `confirmLeave`, `visibilitychange` cloak-on-blur, and launch mode (`openAboutBlank`/`openBlob` + `isInsideLauncher`, ported verbatim). The launch-mode trigger keeps today's behaviour (it fires on load). Leave a comment noting the description says "first click" and that the code fires on load, so a later product decision can align them.
- Consumes: every settings export, `updateSettings`, `useSettings`, `applyBackground`/`saveUpload`/`clearUpload`, all UI primitives.

- [ ] **Step 1: Page layout:**
  - A 220px section list on the left (rows like the rail's, with each section's `Icon` from the legacy markup: `sliders-horizontal`, `palette`, `venetian-mask`, `triangle-alert`, `wifi`, `heart`), driving `#/settings/:section`.
  - The right column, max 760px, shows the section title (`--fs-xl`) and `SettingRow`s: label (`--fs-lg`/600) and description (`--text-2`, `--fs-sm`) on the left, the control on the right, `is-stacked` for wide controls, and a 1px `--line` between rows.
  - A status line (`aria-live="polite"`) for "Saved" and validation messages, as today.
- [ ] **Step 2: Port every row** with its exact copy from `legacy.html`:
  - General: search engine.
  - Appearance: appearance segmented, accent swatches plus custom colour, font, interface size, animations, glass, background upload/link/clear, background dim, background grid, **and the new "Keep sidebar open"** (`railPinned`, description "Show the sidebar all the time instead of on hover.").
  - Cloaking: preset, tab title, tab icon, launch mode, disguise when away, confirm before leaving, disguise text.
  - Panic: key recorder (`Keycap` button, Esc cancels), clear, URL.
  - Proxy: wisp server with validation.
  - Credits: the credits list and the Discord link, using the new `discord` sprite icon.

  Text inputs commit on `change`/blur as today.
- [ ] **Step 3: Verify:**
  1. Every control changes the setting and its live effect (accent, appearance, font, scale, glass, background, grid, disguise text, cloak).
  2. A reload keeps the settings.
  3. Panic fires from the page, from inside a proxied page (via KeyRelay) and from inside a game. Inside a game this works only when the game iframe is same-origin, as before. Check that the old behaviour matches.
  4. Cloak on blur works, and about:blank launch opens the launcher.

  Then run `npx tsc --noEmit && npx vitest run`.
- [ ] **Step 4: Commit**

```bash
git add src
git commit -m "Port settings as a page and the document-level behaviours"
```

---

### Task 11b: Island nav, grid wind and one search

Read the spec section "Revision 2026-10-21: island nav, grid wind, one search" and the renders in `.superpowers/sdd/2026-10-20-react-port-redesign/design-refs/v6/` (`nav-a.png`, `nav-a-sheet.png`, `nav-a*.html`, `v6.mp4`, `v6-search.png`, `v6*.html`). Replace the rail with the island, move the games panel into the island sheet, add the grid wind and the one-search dropdown. Every other surface stays as it is.

**Files:**
- Create: `src/island/Island.tsx`, `src/island/GamesSheet.tsx`, `src/island/island.css` (+ tests), `src/app/GridWind.tsx` (+ a test for the reduced-motion and animations-off guard), `src/pages/home/SearchResults.tsx`, `src/pages/home/search.ts` (+ tests)
- Modify: `src/app/Shell.tsx` / `Shell.css` (island in, rail out, bottom space), `src/app/App.tsx`, `src/pages/home/Home.tsx` / `home.css`
- Delete: `src/rail/*`, once their logic has moved. Keep and move into `src/island/` what is reused: the `VirtualList` / `virtual.ts` / `keys.ts` / `intent` helpers that still apply, and the `orderGamesForRail` usage.

**Interfaces:**
- Consumes: `useGamesCatalog(source)`, `orderGamesForRail`, `useFavorites`, `toggleFavoriteGame`, `useRecents`, `openGame`, the announcements store (unseen dot), `uiStore.setWhatsNew`, the settings open action from Task 11, `navigate` / `useRoute`, the movies and manga `api.ts` search functions, `resolveUrl`, `useSettings().searchEngine`, `openInBrowser`.
- Produces: `<Island/>`, `<GamesSheet/>`, `<GridWind/>`, `<SearchResults query onPick/>`, and `searchEverything(query, deps)` (pure, so it can be tested: games ranking (prefix match first, then substring), section grouping, and the web row).

- [ ] **Step 1:** Write tests for `search.ts` (ranking, grouping, the web row and an empty query), the island (the active pill per route, hover/focus label expansion, the games sheet opening and closing on Escape and outside click, a game click calling `openGame`) and the GridWind guard. Watch them fail.
- [ ] **Step 2:** Build the island and the games sheet to match `nav-a.png` / `nav-a-sheet.png` exactly. Port the rail's games logic (Library/Webports catalogs, favourites tab, filter, hearts, status/retry) into the sheet.
- [ ] **Step 3:** Build `GridWind`: a canvas behind content, ported from the `v6.html` script. Drop the gust and trail when animations are off, under reduced motion or with `showGrid` off. Pause it while `document.hidden`.
- [ ] **Step 4:** Build the one-search dropdown on Home to match `v6-search.png`, with keyboard support.
- [ ] **Step 5:** Remove the rail and move the shared helpers. The whole app at 1440×900, 1366×768 and 390×844 must keep working: every page, the browser, both players and the settings dialog.
- [ ] **Step 6:** Verify with `npx tsc --noEmit && npx vitest run && npm run test:node`. Take screenshots and a short recording, and compare them with the v6 references.
- [ ] **Step 7:** Commit: `git add src && git commit -m "Replace the sidebar with the island nav, add grid wind and one search"`

---

### Task 11c: App-wide elastic motion and a light M3 language

User direction (2026-10-22): "make all the animations in the app kinda elastic like [the island]", and "make the whole app talk like M3 kind of a little bit". **Do not change any sizes, spacing or layout**; the user rejected sizing changes. This pass is motion and interaction feedback only.

**Files:** `src/styles/tokens.css` (the spring tokens move here if they live in `island.css`), `src/styles/base.css`, `src/ui/*` (+ tests), and the CSS of each surface: home, browser, movies, manga, settings, the players and the island sheet.

**Interfaces:**
- Consumes: the spring easing tokens from Task 11b (`--spring-bouncy` / `--spring-soft`, or whatever names it settled on; read `src/island/island.css`).
- Produces: shared motion and state-layer utilities that every surface uses. Suggested: a `.state-layer` mixin pattern, plus a `usePressRipple` hook or a CSS-only ripple.

- [ ] **Step 1: Shared motion.**
  1. Move the spring tokens into `tokens.css`.
  2. Add duration tokens.
  3. Under `prefers-reduced-motion` and `html.no-motion`, every spring collapses to ≤120ms opacity or none.
- [ ] **Step 2: Elastic transitions everywhere.**
  - Dialogs (settings, what's new) spring in by scale and opacity from about 0.94, and close faster with no overshoot.
  - The game and movie player overlays spring in.
  - Select menus and popovers pop from their trigger origin.
  - Switch thumbs travel with a spring.
  - The segmented thumb slides with a spring.
  - Cards, tiles, covers and shortcut tiles squish to about 0.96 on press and spring back.
  - Route changes get a gentle settle on the page container: a short translateY of about 6px plus opacity, then spring to rest. No exit choreography.
  - Animate transform and opacity only.
- [ ] **Step 3: Light M3 language,** with no size changes.
  - State layers (hover 8%, pressed 12%, ink-aware on accent fills) on every interactive element: buttons, icon buttons, rows, tiles, cards, tabs, chips and menu items.
  - A subtle press ripple on buttons, tiles and rows, clipped to their shape and skipped under reduced motion.
  - M3-style switch: the thumb grows when on and shows a small check icon (add `check` from the sprite if needed).
  - Selected segmented options and filter chips show a leading check.
  - Consistent `:focus-visible` rings.
- [ ] **Step 4: Verify.**
  1. Run `npx tsc --noEmit && npx vitest run && npm run test:node`.
  2. Record a short clip per surface (home, settings, a dropdown, the games sheet, the movies grid, the manga reader) into `task-11c-shots/`.
  3. Take screenshots proving sizes did not change: before and after crops of the island, a settings row and a game cover.
- [ ] **Step 5: Commit:** `git add src && git commit -m "Make motion elastic across the app and add a light M3 interaction layer"`

---

### Task 12: What's new, announcement banner, ads

**Files:**
- Create: `src/overlays/WhatsNew.tsx`, `whats-new.css`, `src/app/AnnounceBanner.tsx`, `src/app/useAnnouncements.ts`, `src/lib/ads.ts`, `src/lib/ads.test.ts`
- Modify: `src/rail/QuickActions.tsx` (wire the unseen dot), `src/app/App.tsx`
- Source of truth: `assets/js/b.announcements.js`, `assets/js/b.ads.js`, `assets/json/announcements.json`

**Interfaces:**
- Produces:
  - `useAnnouncements(): { data: Announcements | null; unseen: AnnounceEntry[]; markSeen(): void; bannerVisible: boolean; dismissBanner(): void }`, which ports the storage logic and auto-open rules (the newest entry starts open, and first-time visitors start at the newest entry).
  - `installAds(getState: () => { gamesActive: boolean }): () => void`. It ports `b.ads.js`, with the guard reading `gamesActive` (route is games, or the game player is open) instead of body classes.
- Consumes: `Dialog`, `uiStore.whatsNewOpen`, `useRoute`, `uiStore`.

- [ ] **Step 1: Ads test**

```ts
// src/lib/ads.test.ts
import { shouldShowAd } from "./ads";
it("waits the interval and never fires while a game is active", () => {
  expect(shouldShowAd({ now: 100_000, last: 0, gamesActive: false, intervalMs: 60_000 })).toBe(true);
  expect(shouldShowAd({ now: 100_000, last: 70_000, gamesActive: false, intervalMs: 60_000 })).toBe(false);
  expect(shouldShowAd({ now: 100_000, last: 0, gamesActive: true, intervalMs: 60_000 })).toBe(false);
});
```

Copy the real interval constant and storage key from `b.ads.js`. Run the test and see it fail, implement `shouldShowAd` and `installAds`, and see it pass.

- [ ] **Step 2: WhatsNew** as a `Dialog` (520px wide) with collapsible version headings (a button with `aria-expanded` and a `chevron-down` that rotates), the title as the summary line, a date in `--text-3` and item bullets. It auto-opens once for returning visitors with unseen entries, when the browser route isn't active.
- [ ] **Step 3: AnnounceBanner** in the Shell's banner slot: a 40px bar on `--raise`, the text, an optional https link, and a dismiss `IconButton`. It is hidden when `banner` is null (as it is now). Test it by temporarily editing the JSON locally; don't commit that edit.
- [ ] **Step 4: Verify, then commit**

```bash
git add src
git commit -m "Port what's new, the announcement banner and ads"
```

---

### Task 13: Production build, server smoke test and the SVG build

**Files:**
- Modify: `scripts/build.mjs`, `scripts/build-svg.mjs`, `package.json` (`build`, `check`, `test:node`), `assets/vendor/sapphire.mjs` (relative import fix, only if it is not regenerated by `build:sapphire`. If it is, fix `scripts/build-sapphire.mjs` so the output imports `./scramjet-utils.mjs`)

**Interfaces:**
- Produces: `npm run build` → `dist/` containing `index.html`, `assets/app/*` (obfuscated chunks and CSS), `assets/{img,fonts,vendor,json,extensions,icons,css/colors}`, `assets/js/b.{config,update,appearance,glyphs,monitor}.js`, `scramjet/`, `controller/`, `sw.js` and `.breeze-build.json`. `--relative-paths` keeps working as a no-op-safe flag, since the Vite output is already relative.

- [ ] **Step 1: Rewrite `scripts/build.mjs`:**
  1. Run `vite build` (the JS API: `import { build } from "vite"`).
  2. Copy the static dirs and files listed above into `dist/`, keeping `cpSync` and the existing copy list minus `assets/js` (only the five head scripts) and `assets/css` (only `colors/`).
  3. Minify and obfuscate every `dist/assets/app/*.js` with the existing `OBFUSCATOR_OPTIONS`. With `--relative-paths`, apply the `QUOTED_ABSOLUTE` rewrite first, as today.
  4. Minify the five head scripts (esbuild `transform`) and obfuscate them the same way.
  5. Write `.breeze-build.json` as before.

  Keep the explanatory comments that still apply.
- [ ] **Step 2: Production smoke test.** Run `npm run build`, then `PORT=3418 STATIC_DIR=dist bun run server.ts` (check the env var name in `server.ts`). Then:
  1. Open http://127.0.0.1:3418/. Home renders, the rail works and a game plays.
  2. Check that the server's static allow-list (`STATIC_PREFIXES`, `STATIC_FILES`) covers `assets/app/`. It does, because it is under `assets/`.
- [ ] **Step 3: SVG build.**
  1. Run `npm run build:svg -- --profile same-origin` (or the profile `--list` shows as local-safe).
  2. Serve `svg/` with `python3 -m http.server` and open `index.svg`.
  3. If the app mounts, done. If the module script doesn't execute inside the `foreignObject` document, add an SVG mode: `vite build --mode svg` with `build.rollupOptions.output = { format: "iife", inlineDynamicImports: true }` and the entry script tag changed to a classic `<script src>`. Have `build-svg.mjs` invoke the build with `--svg`, passed through to `scripts/build.mjs`, which uses that mode.
  4. Confirm the path audit passes and that `assets/vendor/sapphire.mjs` has no root-absolute import.
- [ ] **Step 4: Scripts.**
  - `test:node`: only the remaining classic head-script tests (`b.appearance.test.js`, `b.glyphs.test.js`, `b.themes.test.js` and `b.icons.test.js`, the last updated to scan `src/` and `index.html`), plus `ecosystem.config.test.js`.
  - `check`: `npm run typecheck && npm run test:unit && npm run test:node && npm run test:server && node --check` over the five head scripts.
- [ ] **Step 5: Run `npm run check`.** Expected: all green.
- [ ] **Step 6: Commit**

```bash
git add scripts package.json package-lock.json assets/vendor
git commit -m "Build the React app for dist and the SVG/CDN build"
```

---

### Task 14: Remove the classic UI and update docs

**Files:**
- Delete:
  - `legacy.html`
  - `assets/js/`: `b.app.js`, `b.index.js`, `b.browser.js`, `b.browser.url.js`, `b.dropdown.js`, `b.games.js`, `b.games.data.js`, `b.movies.js`, `b.manga.js`, `b.settings.js`, `b.settings.data.js`, `b.announcements.js`, `b.announcements.data.js`, `b.extensions.js`, `b.background.js`, `b.motion.js`, `b.icons.js`, `b.ads.js`, `b.logs.js`, `b.cloud.session.js`, `b.cloud.session.data.js`, and their `.test.js` files
  - `b.globals.test.js` and `b.index.test.js`
  - `assets/css/*.css` (keep `assets/css/colors/`)
- Modify: `README.md` (Run/dev/build/Appearance/Extensions sections), `scripts/build-icons.mjs` comments if they reference removed files, and `b.appearance.js`/`b.glyphs.js` comments that point at `b.settings.data.js` (point them at `src/lib/settings.ts`)

- [ ] **Step 1:** Run `grep -rn "b\.\(app\|index\|browser\|dropdown\|games\|movies\|manga\|settings\|announcements\|extensions\|background\|motion\|icons\|ads\|logs\|cloud\)" --include=*.{ts,tsx,js,mjs,html,json} . | grep -v node_modules | grep -v dist`. Every hit must be in a file being deleted or a comment being updated.
- [ ] **Step 2:** Delete the files with `git rm`.
- [ ] **Step 3:** In `README.md`:
  - Replace "Run" with the `npm run dev` (Vite + `BREEZE_API`) and `npm start` instructions.
  - In "Appearance", say that interface icons are Hugeicons via `<Icon/>` in `src/ui/Icon.tsx`, and add the rail/pinned setting.
  - Keep the SVG/CDN, Announcements and Extensions sections accurate.
- [ ] **Step 4:** Run `npm run check && npm run build`. Expected: green, with no missing files.
- [ ] **Step 5: Commit**

```bash
git add -A assets/js assets/css legacy.html README.md scripts
git commit -m "Remove the classic UI scripts and styles"
```

---

### Task 15: Verification pass, design audit and DESIGN.md

**Files:**
- Create: `DESIGN.md` (via Impeccable's documenter flow), plus fixes anywhere in `src/`

- [ ] **Step 1:** Run every check in the spec's **Testing and verification** list in a real browser (the dev server plus Bun), including 1366×768 and 390×844, light mode, two accents, Glass on/off with a background, and Disguise text on. Fix what fails.
- [ ] **Step 2:** Run `~/.claude/skills/impeccable/scripts/impeccable detect --json src index.html` and fix every finding, or justify it in one line in the commit message.
- [ ] **Step 3:** Write `DESIGN.md` from the built result (tokens, type, rail, components, motion, do's and don'ts), following `~/.claude/skills/impeccable/reference/document.md`.
- [ ] **Step 4:** Run `npm run check && npm run build`, then smoke-test `dist/` once more.
- [ ] **Step 5: Commit**

```bash
git add -A src DESIGN.md
git commit -m "Verify the redesign, fix audit findings and document the design system"
```
