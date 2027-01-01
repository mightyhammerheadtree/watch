# Refract UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle Breeze with the Refract design language (neutral light/dark surfaces, pill controls, one accent, Lucide icons) without changing application behavior.

**Architecture:** Token-first. A new neutral token set (per appearance) plus a per-theme accent file replaces the tinted palettes; a head script resolves `system|light|dark` onto `<html data-appearance>`. Every surface stylesheet is then rewritten against the tokens, and Font Awesome is replaced by a local Lucide SVG sprite. Class names and `data-*` hooks used by JS stay stable.

**Tech Stack:** Plain HTML/CSS/JS, `node --test`, Bun server, `lucide-static` (dev dependency, build-time only).

**Spec:** `docs/superpowers/specs/2026-10-07-refract-ui-redesign-design.md`

## Global Constraints

- No framework, no bundler. Browser code stays in `assets/js/b.*.js` classic scripts with the existing `if (typeof module !== "undefined" && module.exports)` test export pattern.
- Keep every existing class name and `data-*` hook that JS or tests use.
- No behavior changes in browser/games/cloud/proxy JS. The only JS changes are: appearance setting, accent/appearance UI in settings, icon markup, removal of the home-search glow.
- Pill radius token `--r-pill: 999px`; card `--r-md: 16px`; panel `--r-lg: 22px`; `--r-sm: 8px`.
- Control heights `--ctl 36px`, `--ctl-sm 32px`, `--bar 48px`; spacing scale `--sp-1..8` (4px base).
- State layers: hover 8%, pressed 12%, selected 16%.
- Appearance values: `system` (default), `light`, `dark`. `theme` stays the accent key (ids: default, slate, ember, moss, rose, violet, ocean, midnight, crimson).
- Rails (browser tab sidebar, settings rail) and floating menus use the `.surface-dark` token scope in both appearances.
- No visible focus ring on the browser shell (nav, toolbar, tabs); inputs/dialogs keep an accent `:focus-visible` outline.
- Run `npm run test:node` after every task; `npm run check` must pass at the end. Commit only the files a task lists (`git add <paths>`), never `git add -A`.
- Never commit `.claude/launch.json` (local preview config).

## Review Focus

- Stored settings from before this change (no `appearance` key, legacy `breeze:theme` only) must load as `system` + the saved accent. Tested in Task 1.
- Corrupt or hostile localStorage (`breeze_settings` not JSON, `appearance: "neon"`, `theme: "../../x"`) must never break boot or build a bad stylesheet path. Tested in Task 2.
- Every accent must keep readable text on accent fills (>= 4.5:1) in both appearances. Tested in Task 3.
- Every icon referenced in markup or JS must exist in the sprite. Tested in Task 4.
- The dark rail/menu must stay dark with the default accent in light mode (accent must not turn near-black on a dark rail). Checked visually in Tasks 6, 9, 10.

---

## File Structure

- Create `assets/js/b.appearance.js` — resolves appearance/accent before first paint; pure helpers exported for tests.
- Create `assets/js/b.appearance.test.js`
- Create `assets/js/b.icons.js`, `assets/js/b.icons.test.js` — `icon(name, className)` helper + sprite coverage test.
- Create `scripts/build-icons.mjs` — builds `assets/icons/lucide/sprite.svg` from `lucide-static`.
- Create `assets/icons/lucide/sprite.svg` (generated, committed).
- Create `assets/js/b.themes.test.js` — contrast test over `assets/css/colors/*.css`.
- Modify `assets/js/b.settings.data.js` (+ test), `assets/js/b.settings.js`, `assets/js/b.index.js` (+ test), `assets/js/b.dropdown.js`, `assets/js/b.browser.js`.
- Modify `index.html`, `assets/css/*.css`, `assets/css/colors/*.css`.
- Delete `assets/js/b.colors.js`; at the end delete Font Awesome (`assets/icons/css`, `assets/icons/webfonts`, `fa_pro.sh`).
- Preview helper (untracked): `.claude/launch.json`.

---

### Task 1: Appearance setting model

**Files:**
- Modify: `assets/js/b.settings.data.js`
- Test: `assets/js/b.settings.data.test.js`

**Interfaces:**
- Produces: `APPEARANCES` (`[{id,label}]` for system/light/dark), `DEFAULT_SETTINGS.appearance === "system"`, `sanitizeSettings` validates `appearance`; `THEMES[i].swatch` becomes `[darkAccent, lightAccent]`.

- [ ] **Step 1: Write failing tests.** In `b.settings.data.test.js` add `APPEARANCES` to the destructured import, then append:

```js
test("appearance defaults to system and accepts only known values", () => {
  assert.equal(DEFAULT_SETTINGS.appearance, "system");
  assert.deepEqual(APPEARANCES.map((entry) => entry.id), ["system", "light", "dark"]);
  assert.equal(sanitizeSettings({ appearance: "light" }).appearance, "light");
  assert.equal(sanitizeSettings({ appearance: "neon" }).appearance, "system");
  assert.equal(sanitizeSettings(null).appearance, "system");
});

test("settings saved before appearance existed load as system with their accent", () => {
  const storage = memoryStorage({
    [SETTINGS_KEY]: JSON.stringify({ theme: "ocean" }),
  });
  const loaded = loadSettings(storage);
  assert.equal(loaded.appearance, "system");
  assert.equal(loaded.theme, "ocean");
});
```

Also replace the body of the existing test `themes carry a two-colour swatch for the picker` (around line 54) so it asserts each swatch is `[dark, light]` hex accents:

```js
test("themes carry a dark and a light accent swatch for the picker", () => {
  for (const theme of THEMES) {
    assert.equal(theme.swatch.length, 2, theme.id);
    for (const color of theme.swatch) assert.match(color, /^#[0-9a-f]{6}$/i, theme.id);
  }
});
```

- [ ] **Step 2: Run to verify failure.** `node --test assets/js/b.settings.data.test.js` — Expected: FAIL (`APPEARANCES` undefined / swatch mismatch).

- [ ] **Step 3: Implement.** In `b.settings.data.js`:
  - Replace the `THEMES` array and its comment with:

```js
// `swatch` is [dark accent, light accent] and only drives the picker preview;
// the real tokens live in assets/css/colors/<id>.css. A theme is an accent:
// surfaces are neutral in every theme.
const THEMES = [
  { id: "default", label: "Default", swatch: ["#ffffff", "#111111"] },
  { id: "slate", label: "Slate", swatch: ["#a9b6c6", "#7d8ea6"] },
  { id: "ember", label: "Ember", swatch: ["#d9b89a", "#d4915f"] },
  { id: "moss", label: "Moss", swatch: ["#a9c2ad", "#7fa584"] },
  { id: "rose", label: "Rose", swatch: ["#e0a9bb", "#e07a9c"] },
  { id: "violet", label: "Violet", swatch: ["#b9a6e3", "#9a82e0"] },
  { id: "ocean", label: "Ocean", swatch: ["#94c6d9", "#5fb0d0"] },
  { id: "midnight", label: "Midnight", swatch: ["#9eb0e6", "#7a8fe0"] },
  { id: "crimson", label: "Crimson", swatch: ["#e39a9f", "#e0676f"] },
];

const APPEARANCES = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
```

  - Add `appearance: "system",` to `DEFAULT_SETTINGS` right after `theme: "default",`.
  - In `sanitizeSettings` add `appearance: oneOf(APPEARANCES, input.appearance, DEFAULT_SETTINGS.appearance),` after the `theme:` line.
  - Add `APPEARANCES,` to the `breezeSettingsData` object (alphabetical, before `CLOAK_PRESETS`).
  - Update the comment above `LEGACY_THEME_KEY` to: `// Read by b.appearance.js before first paint, so it must stay in step.`

- [ ] **Step 4: Run to verify pass.** `node --test assets/js/b.settings.data.test.js` — Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add assets/js/b.settings.data.js assets/js/b.settings.data.test.js
git commit -m "Add appearance setting and accent swatches" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Appearance runtime (head script)

**Files:**
- Create: `assets/js/b.appearance.js`, `assets/js/b.appearance.test.js`
- Delete: `assets/js/b.colors.js`
- Modify: `index.html` (head), `assets/js/b.settings.js`

**Interfaces:**
- Produces (CommonJS + `window.breezeAppearance`): `resolveAppearance(choice, systemPrefersDark) -> "light"|"dark"`, `readAppearanceChoice(storage) -> "system"|"light"|"dark"`, `readAccent(storage) -> string` (always matches `/^[a-z][a-z-]*$/`, default `"default"`), `applyAppearance(doc, choice, systemPrefersDark)`, `applyAccent(doc, accent)`, `initAppearance(win) -> { sync() }`; `window.breezeAppearance = { sync }`.

- [ ] **Step 1: Write failing tests** — `assets/js/b.appearance.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert/strict");

const {
  applyAccent,
  applyAppearance,
  readAccent,
  readAppearanceChoice,
  resolveAppearance,
} = require("./b.appearance.js");

function storage(entries = {}) {
  return { getItem: (key) => (key in entries ? entries[key] : null) };
}

function fakeDoc() {
  const link = { href: "", setAttribute(name, value) { this[name] = value; } };
  return {
    link,
    documentElement: { dataset: {}, style: {} },
    getElementById: (id) => (id === "colorlink" ? link : null),
  };
}

test("resolveAppearance follows the system only for the system choice", () => {
  assert.equal(resolveAppearance("system", true), "dark");
  assert.equal(resolveAppearance("system", false), "light");
  assert.equal(resolveAppearance("light", true), "light");
  assert.equal(resolveAppearance("dark", false), "dark");
  assert.equal(resolveAppearance("neon", false), "light");
});

test("readAppearanceChoice survives missing, corrupt and hostile storage", () => {
  assert.equal(readAppearanceChoice(storage()), "system");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: "{nope" })), "system");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: "null" })), "system");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: '{"appearance":"neon"}' })), "system");
  assert.equal(readAppearanceChoice(storage({ breeze_settings: '{"appearance":"dark"}' })), "dark");
  assert.equal(readAppearanceChoice({ getItem() { throw new Error("blocked"); } }), "system");
});

test("readAccent prefers saved settings, then the legacy key, and rejects path tricks", () => {
  assert.equal(readAccent(storage()), "default");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"ocean"}' })), "ocean");
  assert.equal(readAccent(storage({ "breeze:theme": "rose" })), "rose");
  assert.equal(readAccent(storage({ breeze_settings: '{"theme":"../../x"}' })), "default");
  assert.equal(readAccent(storage({ "breeze:theme": "a/b" })), "default");
});

test("applyAppearance sets the resolved appearance and the native color scheme", () => {
  const doc = fakeDoc();
  applyAppearance(doc, "system", true);
  assert.equal(doc.documentElement.dataset.appearance, "dark");
  assert.equal(doc.documentElement.style.colorScheme, "dark");
  applyAppearance(doc, "light", true);
  assert.equal(doc.documentElement.dataset.appearance, "light");
});

test("applyAccent points the accent stylesheet at the theme file", () => {
  const doc = fakeDoc();
  applyAccent(doc, "violet");
  assert.equal(doc.link.href, "/assets/css/colors/violet.css");
});
```

- [ ] **Step 2: Run to verify failure.** `node --test assets/js/b.appearance.test.js` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `assets/js/b.appearance.js`:

```js
// Resolves appearance (system/light/dark) and the accent stylesheet before
// first paint. Loaded as a blocking script in <head>, so it must not depend on
// any other module: it reads the raw saved settings itself and distrusts them.

const APPEARANCE_SETTINGS_KEY = "breeze_settings";
const APPEARANCE_LEGACY_THEME_KEY = "breeze:theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function resolveAppearance(choice, systemPrefersDark) {
  if (choice === "light" || choice === "dark") return choice;
  return systemPrefersDark ? "dark" : "light";
}

function readSaved(storage) {
  try {
    const saved = JSON.parse(storage.getItem(APPEARANCE_SETTINGS_KEY) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

function readAppearanceChoice(storage) {
  const choice = readSaved(storage).appearance;
  return choice === "light" || choice === "dark" ? choice : "system";
}

// The value ends up in a stylesheet path, so only plain theme ids pass.
function readAccent(storage) {
  let accent = readSaved(storage).theme;
  if (typeof accent !== "string" || !accent) {
    try {
      accent = storage.getItem(APPEARANCE_LEGACY_THEME_KEY);
    } catch {
      accent = null;
    }
  }
  return typeof accent === "string" && /^[a-z][a-z-]*$/.test(accent) ? accent : "default";
}

function applyAppearance(doc, choice, systemPrefersDark) {
  const resolved = resolveAppearance(choice, systemPrefersDark);
  doc.documentElement.dataset.appearance = resolved;
  doc.documentElement.style.colorScheme = resolved;
}

function applyAccent(doc, accent) {
  const link = doc.getElementById("colorlink");
  const href = `/assets/css/colors/${accent}.css`;
  if (link && link.href !== href && link.getAttribute?.("href") !== href) {
    link.setAttribute("href", href);
  }
}

function initAppearance(win) {
  const query = win.matchMedia ? win.matchMedia(DARK_QUERY) : null;

  function sync() {
    let storage = null;
    try {
      storage = win.localStorage;
    } catch {
      storage = null;
    }
    const safe = storage || { getItem: () => null };
    applyAppearance(win.document, readAppearanceChoice(safe), Boolean(query && query.matches));
    applyAccent(win.document, readAccent(safe));
  }

  sync();
  if (query && query.addEventListener) query.addEventListener("change", sync);
  return { sync };
}

if (typeof window !== "undefined") {
  window.breezeAppearance = initAppearance(window);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    applyAccent,
    applyAppearance,
    initAppearance,
    readAccent,
    readAppearanceChoice,
    resolveAppearance,
  };
}
```

Note: `applyAccent`'s guard compares both `link.href` (property) and the attribute so the fake doc (property) and real DOM (attribute) both work; if the test's fake link has `href: ""` it falls through and sets.

- [ ] **Step 4: Wire into the page.**
  - `index.html` `<head>`: after `<meta name="viewport" …>` add `<meta name="color-scheme" content="dark light" />`. After the `colorlink` `<link>` block (before `b.logs.js`) add `<script src="/assets/js/b.appearance.js"></script>`. Remove `<script src="/assets/js/b.colors.js"></script>` from the body.
  - `git rm assets/js/b.colors.js`.
  - `b.settings.js` `apply()`: after `applyTheme(settings);` add `window.breezeAppearance?.sync();`. In `applyTheme`, leave as is (it stays correct; `sync` is idempotent).

- [ ] **Step 5: Run tests.** `npm run test:node` — Expected: PASS. Also `node --check assets/js/b.appearance.js`.

- [ ] **Step 6: Commit.**

```bash
git add assets/js/b.appearance.js assets/js/b.appearance.test.js assets/js/b.settings.js index.html
git commit -m "Resolve appearance and accent before first paint" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
(`git rm` already staged the deletion.)

---

### Task 3: Design tokens and accent files

**Files:**
- Modify: `assets/css/index.css` (token block at top only), `assets/css/colors/*.css` (all nine)
- Create: `assets/js/b.themes.test.js`

**Interfaces:**
- Produces CSS tokens used by every later task: `--r-pill --r-sm --r-md --r-lg --sp-1..8 --elev-1 --elev-2 --ease`; neutrals `--bg --bg-1..4 --border --border-2..4 --text --text-bright --text-2 --text-muted --scrim --menu-bg --danger --ok --warn`; accent `--accent --on-accent --accent-container`; states `--field --field-hover --field-press --hover --press --select --ring --tint-faint --tint-hover`. Temporary aliases (removed in Task 11): `--accent-2` (= `--text-2`), `--accent-muted` (= `--text-muted`), `--text-accent` (= `--on-accent`).

- [ ] **Step 1: Write the contrast test** — `assets/js/b.themes.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { THEMES } = require("./b.settings.data.js");

const dir = path.join(__dirname, "..", "css", "colors");

function luminance(hex) {
  const channels = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function tokens(block) {
  return {
    accent: /--accent:\s*(#[0-9a-f]{6})/i.exec(block)?.[1],
    on: /--on-accent:\s*(#[0-9a-f]{6})/i.exec(block)?.[1],
  };
}

test("every theme file defines dark and light accents with readable text on them", () => {
  for (const theme of THEMES) {
    const css = fs.readFileSync(path.join(dir, `${theme.id}.css`), "utf8");
    const dark = /:root,\s*\.surface-dark\s*\{([^}]*)\}/.exec(css)?.[1];
    const light = /:root\[data-appearance="light"\]\s*\{([^}]*)\}/.exec(css)?.[1];
    assert.ok(dark && light, `${theme.id} needs both blocks`);

    const darkTokens = tokens(dark);
    const lightTokens = tokens(light);
    assert.equal(darkTokens.accent.toLowerCase(), theme.swatch[0].toLowerCase(), `${theme.id} dark swatch`);
    assert.equal(lightTokens.accent.toLowerCase(), theme.swatch[1].toLowerCase(), `${theme.id} light swatch`);
    assert.ok(contrast(darkTokens.accent, darkTokens.on) >= 4.5, `${theme.id} dark contrast`);
    assert.ok(contrast(lightTokens.accent, lightTokens.on) >= 4.5, `${theme.id} light contrast`);
  }
});
```

- [ ] **Step 2: Run to verify failure.** `node --test assets/js/b.themes.test.js` — Expected: FAIL (blocks missing).

- [ ] **Step 3: Rewrite the nine accent files.** Each file has exactly this shape (values per theme from the table), replacing the whole file:

```css
:root,
.surface-dark {
    --accent: #a9b6c6;
    --on-accent: #0a0a0a;
}

:root[data-appearance="light"] {
    --accent: #7d8ea6;
    --on-accent: #111111;
}
```

| theme | dark `--accent` | light `--accent` | light `--on-accent` |
|---|---|---|---|
| default | `#ffffff` | `#111111` | `#ffffff` |
| slate | `#a9b6c6` | `#7d8ea6` | `#111111` |
| ember | `#d9b89a` | `#d4915f` | `#111111` |
| moss | `#a9c2ad` | `#7fa584` | `#111111` |
| rose | `#e0a9bb` | `#e07a9c` | `#111111` |
| violet | `#b9a6e3` | `#9a82e0` | `#111111` |
| ocean | `#94c6d9` | `#5fb0d0` | `#111111` |
| midnight | `#9eb0e6` | `#7a8fe0` | `#111111` |
| crimson | `#e39a9f` | `#e0676f` | `#111111` |

Dark `--on-accent` is `#0a0a0a` for all nine.

- [ ] **Step 4: Replace the token block** at the top of `assets/css/index.css` (everything above the `*, *::before` reset, i.e. the leading comment and first `:root`) with:

```css
/* Refract design tokens. Surfaces are neutral in every theme; a theme only
   supplies the accent (assets/css/colors/<id>.css). `.surface-dark` re-scopes
   the dark set so rails and floating menus stay dark in light mode. */
:root {
    --r-pill: 999px; /* tabs, buttons, inputs, menu items, tooltips */
    --r-sm: 8px;
    --r-md: 16px;    /* cards */
    --r-lg: 22px;    /* panels and dialogs */
    --sp-1: 4px;
    --sp-2: 8px;
    --sp-3: 12px;
    --sp-4: 16px;
    --sp-5: 20px;
    --sp-6: 24px;
    --sp-7: 28px;
    --sp-8: 32px;
    --ctl: 36px;
    --ctl-sm: 32px;
    --bar: 48px;
    --fs-xs: 0.74rem;
    --fs-sm: 0.82rem;
    --fs-md: 0.9rem;
    --fs-lg: 1.05rem;
    --elev-1: 0 1px 2px rgba(0, 0, 0, 0.16), 0 10px 28px -14px rgba(0, 0, 0, 0.45);
    --elev-2: 0 14px 36px -10px rgba(0, 0, 0, 0.55);
    --ease: cubic-bezier(0.2, 0, 0, 1);
}

/* Dark is the base set, so a page without data-appearance still renders. */
:root,
:root[data-appearance="dark"],
.surface-dark {
    --bg: #000000;
    --bg-1: #0a0a0a;
    --bg-2: #111111;
    --bg-3: #161616;
    --bg-4: #1e1e1e;
    --border: #262626;
    --border-2: #333333;
    --border-3: #444444;
    --border-4: #555555;
    --text: #d4d4d4;
    --text-bright: #ffffff;
    --text-2: #a3a3a3;
    --text-muted: #8a8a8a;
    --scrim: rgba(0, 0, 0, 0.6);
    --menu-bg: rgba(24, 24, 24, 0.8);
    --danger: #ff8a8a;
    --ok: #86d78a;
    --warn: #e5c46b;
}

:root[data-appearance="light"] {
    --bg: #f4f4f4;
    --bg-1: #ffffff;
    --bg-2: #f8f8f8;
    --bg-3: #f0f0f0;
    --bg-4: #e8e8e8;
    --border: #e4e4e4;
    --border-2: #d4d4d4;
    --border-3: #bdbdbd;
    --border-4: #a3a3a3;
    --text: #262626;
    --text-bright: #111111;
    --text-2: #525252;
    --text-muted: #737373;
    --scrim: rgba(0, 0, 0, 0.35);
    --menu-bg: rgba(24, 24, 24, 0.8);
    --danger: #c62828;
    --ok: #2e7d32;
    --warn: #8a6d00;
}

/* Derived tokens. They sit on the same elements as the sets above so they
   resolve against whichever neutrals are in scope. */
:root,
.surface-dark {
    --field: var(--bg-4);
    --field-hover: color-mix(in srgb, var(--field), var(--text-bright) 8%);
    --field-press: color-mix(in srgb, var(--field), var(--text-bright) 12%);
    --hover: color-mix(in srgb, var(--text-bright) 8%, transparent);
    --press: color-mix(in srgb, var(--text-bright) 12%, transparent);
    --select: color-mix(in srgb, var(--text-bright) 16%, transparent);
    --accent-container: color-mix(in srgb, var(--accent) 16%, var(--bg-1));
    --ring: color-mix(in srgb, var(--accent) 55%, transparent);
    --tint-faint: color-mix(in srgb, var(--text-bright) 3%, transparent);
    --tint-hover: var(--hover);

    /* Retired names, still read by surfaces not yet rewritten. Removed once
       the last surface moves to the tokens above. */
    --accent-2: var(--text-2);
    --accent-muted: var(--text-muted);
    --text-accent: var(--on-accent);
}

.surface-dark {
    color: var(--text);
}
```

Note: the light `--menu-bg` is intentionally the dark translucent value; menus carry `.surface-dark` anyway.

- [ ] **Step 5: Run tests.** `npm run test:node` — Expected: PASS (new contrast test included).

- [ ] **Step 6: Visual smoke check.** Create `.claude/launch.json` (untracked):

```json
{
  "version": "0.0.1",
  "configurations": [
    { "name": "breeze", "runtimeExecutable": "bun", "runtimeArgs": ["run", "server.ts"], "port": 3000 }
  ]
}
```
Start it with `preview_start name=breeze`, load `/`, run `document.documentElement.dataset.appearance` via the JS tool → expect `dark` or `light` per OS. Set `localStorage.setItem("breeze_settings", JSON.stringify({appearance:"light",theme:"ocean"}))`, reload, screenshot. Expected: page is light-neutral (rest of UI still old shapes; that is fine at this stage).

- [ ] **Step 7: Commit.**

```bash
git add assets/css/index.css assets/css/colors assets/js/b.themes.test.js
git commit -m "Introduce neutral light/dark tokens and accent-only themes" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Lucide icon sprite and helper

**Files:**
- Create: `scripts/build-icons.mjs`, `assets/icons/lucide/sprite.svg`, `assets/js/b.icons.js`, `assets/js/b.icons.test.js`
- Modify: `package.json` (devDependency `lucide-static`, script `build:icons`), `index.html`, `assets/js/b.browser.js`, `assets/js/b.dropdown.js`, `assets/css/index.css` (append `.icon`), selectors targeting `i` in `assets/css/*.css`

**Interfaces:**
- Produces: `icon(name, className = "") -> string` (SVG markup using `<use>`), `window.breezeIcons = { icon }`, `.icon` CSS class (1em, stroke currentColor).
- Icon name map (Font Awesome → Lucide): `gamepad-modern`→`gamepad-2`, `clapperboard`→`clapperboard`, `search`/`magnifying-glass`→`search`, `gear`→`settings` (nav) and `sliders-horizontal` (settings General tab), `palette`→`palette`, `hood-cloak`→`venetian-mask`, `triangle-exclamation`→`triangle-alert`, `wifi`→`wifi`, `xmark`→`x`, `sidebar`→`panel-left`, `arrow-left`/`arrow-right` same, `rotate-right`→`rotate-cw`, `expand`→`maximize`, `plus`→`plus`, `house`→`house`, `chevron-down`→`chevron-down`, `check`→`check`.

- [ ] **Step 1: Install and verify names.**

```bash
npm install --save-dev lucide-static
for n in gamepad-2 clapperboard search settings sliders-horizontal palette venetian-mask triangle-alert wifi x panel-left arrow-left arrow-right rotate-cw maximize plus house chevron-down check; do test -f node_modules/lucide-static/icons/$n.svg || echo "MISSING $n"; done
```
Expected: no `MISSING` lines. If any is missing, `ls node_modules/lucide-static/icons | grep <word>` and pick the closest name, then use that name consistently below.

- [ ] **Step 2: Write the sprite builder** `scripts/build-icons.mjs`:

```js
// Builds assets/icons/lucide/sprite.svg from lucide-static. Only the icons
// Breeze uses are included. Run: npm run build:icons
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ICONS = [
  "arrow-left", "arrow-right", "check", "chevron-down", "clapperboard",
  "gamepad-2", "house", "maximize", "palette", "panel-left", "plus",
  "rotate-cw", "search", "settings", "sliders-horizontal", "triangle-alert",
  "venetian-mask", "wifi", "x",
];

const symbols = ICONS.map((name) => {
  const svg = readFileSync(join(root, "node_modules/lucide-static/icons", `${name}.svg`), "utf8");
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>[\s\S]*$/, "").trim();
  return `<symbol id="${name}" viewBox="0 0 24 24">${inner}</symbol>`;
});

const out = join(root, "assets/icons/lucide/sprite.svg");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`,
);
console.log(`wrote ${ICONS.length} icons to ${out}`);
```

Add to `package.json` scripts: `"build:icons": "node scripts/build-icons.mjs"`. Run `npm run build:icons`; expect `wrote 19 icons`.

- [ ] **Step 3: Write failing tests** `assets/js/b.icons.test.js`:

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { icon } = require("./b.icons.js");

const root = path.join(__dirname, "..", "..");
const sprite = fs.readFileSync(path.join(root, "assets/icons/lucide/sprite.svg"), "utf8");

test("icon builds an svg that references the sprite", () => {
  const markup = icon("x", "dropdown-chevron");
  assert.match(markup, /^<svg class="icon dropdown-chevron"/);
  assert.match(markup, /aria-hidden="true"/);
  assert.match(markup, /href="\/assets\/icons\/lucide\/sprite\.svg#x"/);
});

test("icon rejects names that could escape the attribute", () => {
  assert.throws(() => icon('x"><script>'));
  assert.throws(() => icon(""));
});

test("every icon used in the page markup and scripts exists in the sprite", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const scripts = fs
    .readdirSync(__dirname)
    .filter((file) => file.endsWith(".js") && !file.endsWith(".test.js"))
    .map((file) => fs.readFileSync(path.join(__dirname, file), "utf8"))
    .join("\n");

  const used = new Set();
  for (const match of html.matchAll(/sprite\.svg#([a-z0-9-]+)/g)) used.add(match[1]);
  for (const match of scripts.matchAll(/\bicon\("([a-z0-9-]+)"/g)) used.add(match[1]);

  assert.ok(used.size > 0);
  for (const name of used) {
    assert.ok(sprite.includes(`<symbol id="${name}"`), `sprite is missing ${name}`);
  }
});
```

- [ ] **Step 4: Run to verify failure.** `node --test assets/js/b.icons.test.js` — Expected: FAIL (module missing).

- [ ] **Step 5: Implement** `assets/js/b.icons.js`:

```js
// Icon markup for JS-created UI. Static markup in index.html writes the same
// <svg><use></svg> by hand; b.icons.test.js checks both against the sprite.

const SPRITE_URL = "/assets/icons/lucide/sprite.svg";

function icon(name, className = "") {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid icon name: ${name}`);
  const classes = className ? `icon ${className}` : "icon";
  return `<svg class="${classes}" aria-hidden="true" focusable="false"><use href="${SPRITE_URL}#${name}"></use></svg>`;
}

if (typeof window !== "undefined") {
  window.breezeIcons = { icon };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { icon };
}
```

- [ ] **Step 6: Add the `.icon` style.** Append to `assets/css/index.css`:

```css
/* Lucide icons: stroked glyphs sized by font-size and coloured by `color`. */
.icon {
    width: 1em;
    height: 1em;
    flex: 0 0 auto;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
}
```

- [ ] **Step 7: Migrate markup and JS.**
  - `index.html`: add `<script src="/assets/js/b.icons.js"></script>` to the `<head>` after `b.appearance.js`. Replace every `<i class="fas fa-NAME ..."></i>` with `<svg class="icon [extra classes]" aria-hidden="true"><use href="/assets/icons/lucide/sprite.svg#LUCIDE"></use></svg>` using the name map (keep extra classes such as `games-search-icon`, `browser-omnibox-icon`; the settings General tab uses `sliders-horizontal`, the nav settings button uses `settings`). Remove `<link rel="stylesheet" href="/assets/icons/css/all.css">`.
  - `b.browser.js`: tab icon `icon.innerHTML = window.breezeIcons.icon("house");` and close `close.innerHTML = window.breezeIcons.icon("x");`.
  - `b.dropdown.js`: trigger `'<span class="dropdown-value"></span>' + window.breezeIcons.icon("chevron-down", "dropdown-chevron")`; option `'<span class="dropdown-option-label"></span>' + window.breezeIcons.icon("check", "dropdown-check")`. (Use plain `window.breezeIcons.icon` here; the test regex only matches bare `icon("…")`, so also add a one-line comment in each file listing the icon names, e.g. `// icons: icon("chevron-down") icon("check")`, so coverage sees them.)
  - CSS: in `browser.css` `.browser-newtab i` → `.browser-newtab .icon`; `settings.css` `.settings-tab i` / `.settings-tab.is-active i, .settings-tab:hover i` → `.icon`. `grep -n "\bi\b\|\.fas\|fa-" assets/css/*.css | grep -v icons/css` must return nothing afterward.

- [ ] **Step 8: Run tests.** `npm run test:node` — Expected: PASS.

- [ ] **Step 9: Visual check.** Reload the preview; nav, toolbar, tab rail, settings tabs, dropdown chevrons all show Lucide glyphs (no missing boxes). Read console for errors via `read_console_messages`.

- [ ] **Step 10: Commit.**

```bash
git add package.json package-lock.json scripts/build-icons.mjs assets/icons/lucide assets/js/b.icons.js assets/js/b.icons.test.js index.html assets/js/b.browser.js assets/js/b.dropdown.js assets/css
git commit -m "Replace Font Awesome usage with a local Lucide sprite" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Top nav and homepage

**Files:**
- Modify: `index.html` (nav, home template), `assets/css/index.css`, `assets/js/b.index.js`, `assets/js/b.index.test.js`

**Interfaces:**
- Consumes: tokens from Task 3, `.icon` from Task 4.

- [ ] **Step 1: Remove the glow from JS (tests first).** In `b.index.test.js`, delete the tests `advanceGlowAxis…`, `getGlowPosition…`, `getGlowIntensity…` and drop those names from the import (keep `pickSplashText`). Run `node --test assets/js/b.index.test.js` — Expected: PASS (still green, fewer tests).

- [ ] **Step 2: Simplify `b.index.js`.** Delete `getGlowPosition`, `getGlowIntensity`, `advanceGlowAxis` and reduce `initializeHomeSearch` to:

```js
function initializeHomeSearch(root = document) {
  const searchInput = root.querySelector(".home-search");
  if (!searchInput) return;
  searchInput.placeholder = pickSplashText(SEARCH_SPLASHES);
}
```
and set `module.exports = { initializeHomeSearch, pickSplashText };`. Keep `window.breezeHome` unchanged. Run `npm run test:node` — Expected: PASS.

- [ ] **Step 3: Nav markup.** In `index.html` remove the inline `style="…"` on the home button and give it a class: `<button class="nav-home" data-open-home title="Home"><img … alt="breeze logo"><span>breeze</span></button>`. Remove the three `.search-light-border/.search-light-inset/.search-light` spans from the `home-view` template.

- [ ] **Step 4: Rewrite `nav.nav` / home CSS** in `index.css` (replace the `nav.nav*`, `.search-*`, `.home-shortcut*` and `.grid` rules; keep selectors):

```css
nav.nav {
    position: absolute;
    top: var(--sp-2);
    z-index: 324897;
    display: flex;
    width: 100vw;
    height: calc(var(--ctl) + var(--sp-4));
    padding: var(--sp-2) var(--sp-3);
    align-items: center;
}

nav.nav div {
    display: flex;
    gap: var(--sp-2);
}

nav.nav div button {
    display: grid;
    width: var(--ctl);
    height: var(--ctl);
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: var(--field);
    color: var(--text);
    font-size: 1.05rem;
    cursor: pointer;
    transition: background-color 130ms var(--ease), color 130ms var(--ease);
}

nav.nav div button:hover { background: var(--field-hover); color: var(--text-bright); }
nav.nav div button:active { background: var(--field-press); }
nav.nav div button:focus-visible { outline: 0; }

nav.nav div button.nav-home {
    display: flex;
    width: auto;
    gap: var(--sp-2);
    padding: 0 var(--sp-4) 0 var(--sp-3);
    font-size: var(--fs-md);
    font-weight: 600;
}

nav.nav .nav-home img { height: 18px; }
nav.nav .right { margin-left: auto; }
```

Home search (flat pill, accent only on focus):

```css
.search-shell {
    display: flex;
    width: 100%;
    min-height: 52px;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-5);
    border-radius: var(--r-pill);
    background: var(--bg-1);
    box-shadow: inset 0 0 0 1px var(--border-2), var(--elev-1);
    transition: box-shadow 130ms var(--ease), background-color 130ms var(--ease);
}

.search-shell:focus-within {
    box-shadow: inset 0 0 0 2px var(--accent), var(--elev-1);
}

.search-icon { color: var(--text-muted); font-size: 1rem; display: grid; place-items: center; }
.search-shell:focus-within .search-icon { color: var(--text-bright); }
.search-shell input { min-width: 0; flex: 1; padding: 0; border: 0; outline: 0; background: transparent; color: var(--text-bright); caret-color: var(--accent); font-size: 1rem; }
.search-shell input::placeholder { color: var(--text-muted); opacity: 1; }
.search-shell input::-webkit-search-cancel-button { appearance: none; -webkit-appearance: none; display: none; }
.search-key { padding: 5px var(--sp-3); border-radius: var(--r-pill); background: var(--field); color: var(--text-muted); font-size: 0.7rem; line-height: 1; }
```

Shortcut tiles: `.home-shortcut` → `width 72px; height 80px; border-radius: var(--r-md); background: var(--bg-1); box-shadow: inset 0 0 0 1px var(--border);` hover `background: var(--bg-3)`, label color `var(--text-2)` (hover `var(--text-bright)`); focus-visible `outline: 2px solid var(--accent); outline-offset: 2px`. Keep the existing 540px media-query structure with the same shrink values, `.search-shell` radius unchanged (pill). `.grid` background lines use `var(--tint-faint)` (already neutral now) — leave. `h1` color `var(--text-bright)`. Delete all `.search-light*`, `--bg-x/--bg-y/--glow-opacity` and the `search-light` reduced-motion entries.

- [ ] **Step 5: Verify visually** (dark + light, desktop 1280 + mobile 375 via `resize_window`): nav pills, search pill with accent ring on focus, tiles. Set accent to two themes via `localStorage` + reload.

- [ ] **Step 6: Run tests, commit.**

```bash
npm run test:node
git add index.html assets/css/index.css assets/js/b.index.js assets/js/b.index.test.js
git commit -m "Restyle top nav and homepage" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Browser chrome

**Files:**
- Modify: `assets/css/browser.css`, `index.html` (add `surface-dark` class to `.browser-sidebar`)

**Interfaces:**
- Consumes: `.surface-dark`, `--accent`, `--on-accent`, `--hover`, `--press`, `--select`, `--elev-1`.

- [ ] **Step 1: Markup.** `<aside class="browser-sidebar surface-dark">`.

- [ ] **Step 2: Rewrite rules.** Apply these changes in `browser.css` (keep all selectors, rewrite declarations):
  - `.browser` background `var(--bg)`; header comment updated to describe the Refract layout (toolbar and rail on the window background, the page as one raised panel).
  - `.browser-btn`: `border-radius: var(--r-pill)`, `color: var(--text-2)`, hover `background: var(--hover); color: var(--text-bright)`, active `background: var(--press)`, `:focus-visible { outline: 0 }`.
  - `.browser-omnibox`: `background: var(--field)`, `border-radius: var(--r-pill)`, hover `var(--field-hover)`, focus-within `box-shadow: inset 0 0 0 2px var(--accent)` (no outer ring), icon/placeholder `var(--text-muted)`, input `var(--text-bright)`; spinner border `var(--border-3)` / top `var(--accent)`.
  - `.browser-sidebar`: `padding: var(--sp-2)`, `border-radius: var(--r-lg)`, `background: var(--bg-1)`, `margin-right: 0`; width 200px, collapsed `width: calc(var(--ctl) + var(--sp-4))`. Because it carries `.surface-dark` the inherited tokens are dark.
  - `.browser-newtab`: pill (`--r-pill`), `color: var(--text-2)`, hover `var(--hover)`.
  - `.browser-tab`: `height: var(--ctl)`, `border-radius: var(--r-pill)`, `color: var(--text-2)`, hover `background: var(--hover); color: var(--text-bright)`. Active:

```css
.browser-tab.is-active {
    background: var(--accent);
    color: var(--on-accent);
}

.browser-tab.is-active .browser-tab-close:hover {
    background: color-mix(in srgb, var(--on-accent) 14%, transparent);
}
```
  - `.browser-tab-close`: `border-radius: var(--r-pill)`, hover `background: var(--press)`.
  - `.browser-frames`: `border-radius: var(--r-lg)`, `background: var(--bg-1)`, `box-shadow: var(--elev-1)`.
  - `.browser-error`: `background: var(--menu-bg); backdrop-filter: blur(16px); border-radius: var(--r-pill); box-shadow: var(--elev-2)`; add `class` use of `surface-dark` in markup (`<div class="browser-error surface-dark" hidden>`), text `var(--text)`; `.browser-retry`: pill, `background: var(--accent); color: var(--on-accent)`.
  - Collapsed/mobile rules: widths expressed with the same `calc(var(--ctl) + var(--sp-4))`; tab/newtab become `var(--ctl)` circles (pill radius).

- [ ] **Step 3: Verify visually.** Open the browser overlay (nav Browser button), open 2–3 tabs, collapse the rail, toggle light/dark, default accent in light mode: the rail is dark, active tab is a white pill with dark text. Check 375px width. Screenshot each.

- [ ] **Step 4: Commit.**

```bash
git add index.html assets/css/browser.css
git commit -m "Restyle browser chrome with dark rail and accent tab pills" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Games

**Files:**
- Modify: `assets/css/games.css`

- [ ] **Step 1: Rewrite declarations** (selectors unchanged):
  - `.games` backdrop `background: var(--scrim)`; keep `backdrop-filter: blur(4px)`.
  - `.games-panel`: `border-radius: var(--r-lg)`, `background: var(--bg-1)`, `box-shadow: var(--elev-2)`.
  - `.games-close`, `.direct-game-close`: `border-radius: var(--r-pill)`; close hover `background: var(--hover)`; direct-game-close keeps its dark translucent look (`rgba(17,17,17,.72)`, white icon) since it floats over a game.
  - `.games-search`: `background: var(--field)`, `border-radius: var(--r-pill)`, `padding: 0 var(--sp-4)`, hover `var(--field-hover)`, focus-within `box-shadow: inset 0 0 0 2px var(--accent)`; icon/placeholder `var(--text-muted)`.
  - `.games-controls .dropdown { width: 140px }` (dropdown restyle in Task 10).
  - `.games-card`: `border-radius: var(--r-md)`, `background: var(--bg-3)`, `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; box-shadow: none }`; label gradient stays dark (it sits on art), text `#fff`.
  - `.games-status.is-error { color: var(--danger) }`.
  - Page-mode rules (`.games-page-*`) unchanged apart from tokens; `.games-page-view` background `var(--bg)`.
  - Grid mask and scrollbar colors use `var(--border-2)`.

- [ ] **Step 2: Verify.** Games button → modal, search, source dropdown, hover a card, light + dark, 375px. Screenshot.

- [ ] **Step 3: Commit.**

```bash
git add assets/css/games.css
git commit -m "Restyle games modal" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Cloud player

**Files:**
- Modify: `assets/css/cloud-player.css`

- [ ] **Step 1: Rewrite declarations:**
  - `.cloud-player` background `var(--bg)`; toolbar `background: var(--bg-1)`.
  - `.cloud-player-button`: `border-radius: var(--r-pill)`, `color: var(--text-2)`, hover/focus `background: var(--hover); color: var(--text-bright)`; `.cloud-player-end:hover` → `background: color-mix(in srgb, var(--danger) 18%, transparent); color: var(--danger)`.
  - Status dot colors: `var(--ok)` default, `var(--warn)` loading, `var(--danger)` error; error text `var(--danger)`.
  - `.cloud-player-feedback-card`: tonal card — `padding: var(--sp-6) var(--sp-8); border-radius: var(--r-lg); background: var(--bg-1); box-shadow: var(--elev-1)`.
  - Spinner border `var(--border-2)` / top `var(--accent)`; message color `var(--text-2)`.
  - `.cloud-player-retry`: pill, `background: var(--accent); color: var(--on-accent)`, hover `filter: brightness(1.08)`.

- [ ] **Step 2: Verify.** The player needs a cloud session; verify by forcing the DOM state in the JS tool: `const p=document.querySelector('[data-cloud-player]'); p.hidden=false; p.dataset.state='loading'` then `'error'` (and unhide `.cloud-player-retry`). Screenshot both states, light and dark. Reset with `p.hidden=true`.

- [ ] **Step 3: Commit.**

```bash
git add assets/css/cloud-player.css
git commit -m "Restyle cloud player" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Settings (including appearance and accent controls)

**Files:**
- Modify: `index.html` (settings), `assets/js/b.settings.js`, `assets/css/settings.css`

**Interfaces:**
- Consumes: `data.APPEARANCES`, `data.THEMES` (Task 1), `window.breezeAppearance.sync` (Task 2).

- [ ] **Step 1: Markup.** Add `surface-dark` to the rail: `<aside class="settings-rail surface-dark">`. In the Appearance section, insert before the Theme row:

```html
<div class="settings-row">
  <div class="settings-row-text">
    <span class="settings-row-label">Appearance</span>
    <p class="settings-row-desc">Light, dark, or follow your device.</p>
  </div>
  <div class="settings-row-control">
    <div class="settings-segmented" role="radiogroup" aria-label="Appearance" data-appearance-group></div>
  </div>
</div>
```
Rename the Theme row label to `Accent` and its description to `The color used for selected and active items. Applies instantly.` (keep `data-theme-grid`).

- [ ] **Step 2: JS.** In `b.settings.js` add after `const themeGrid …`: `const appearanceGroup = modal.querySelector("[data-appearance-group]");`. Replace `renderThemes` with:

```js
  function renderAppearance(settings) {
    appearanceGroup.replaceChildren(
      ...data.APPEARANCES.map((entry) => {
        const active = entry.id === settings.appearance;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "settings-segment" + (active ? " is-active" : "");
        button.setAttribute("role", "radio");
        button.setAttribute("aria-checked", String(active));
        button.textContent = entry.label;
        button.addEventListener("click", () => {
          renderAppearance(update({ appearance: entry.id }));
          flash("saved");
        });
        return button;
      }),
    );
  }

  function renderThemes(settings) {
    themeGrid.replaceChildren(
      ...data.THEMES.map((theme) => {
        const active = theme.id === settings.theme;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "settings-accent" + (active ? " is-active" : "");
        button.setAttribute("aria-pressed", String(active));
        button.title = theme.label;

        const dot = document.createElement("span");
        dot.className = "settings-accent-dot";
        dot.style.setProperty("--swatch-dark", theme.swatch[0]);
        dot.style.setProperty("--swatch-light", theme.swatch[1]);

        const label = document.createElement("span");
        label.className = "settings-accent-label";
        label.textContent = theme.label;

        button.append(dot, label);
        button.addEventListener("click", () => {
          renderThemes(update({ theme: theme.id }));
        });
        return button;
      }),
    );
  }
```
and in `render()` call `renderAppearance(settings);` before `renderThemes(settings);`.

- [ ] **Step 3: CSS.** Update `settings.css` (selectors kept unless noted):
  - `.settings` backdrop `var(--scrim)`; `.settings-panel` `border-radius: var(--r-lg)` (set `--r-lg` is 22px), `background: var(--bg-1)`, `box-shadow: var(--elev-2)`.
  - `.settings-rail` `background: var(--bg-1)` plus `margin: var(--sp-2); border-radius: calc(var(--r-lg) - var(--sp-2)); padding: var(--sp-3)` (dark via `.surface-dark`); on mobile (<=640px) `margin: var(--sp-2)`.
  - `.settings-tab`: pill, `color: var(--text-2)`, hover `background: var(--hover)`, active:

```css
.settings-tab.is-active {
    background: var(--accent);
    color: var(--on-accent);
}

.settings-tab.is-active .icon,
.settings-tab:hover .icon {
    color: inherit;
}
```
  - `.settings-close`, `.settings-ghost`: pill radius, hover `var(--hover)`.
  - `.settings-input`, `.settings-keycap`: `border-radius: var(--r-pill)`, `background: var(--field)`, hover `var(--field-hover)`, `.settings-input:focus { box-shadow: inset 0 0 0 2px var(--accent) }`; `.is-recording` color `var(--accent)`.
  - `.settings-status.is-error { color: var(--danger) }`.
  - Switch (M3 style):

```css
.settings-switch {
    width: 44px;
    height: 26px;
    border-radius: var(--r-pill);
    background: var(--field);
    box-shadow: inset 0 0 0 2px var(--border-3);
}
.settings-switch:hover { background: var(--field-hover); }
.settings-switch:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.settings-switch-knob { top: 5px; left: 5px; width: 16px; height: 16px; background: var(--text-muted); }
.settings-switch[aria-checked="true"] { background: var(--accent); box-shadow: none; }
.settings-switch[aria-checked="true"] .settings-switch-knob { width: 20px; height: 20px; top: 3px; left: 3px; background: var(--on-accent); transform: translateX(18px); }
```
  - Delete the `.settings-theme*` rules; add segmented + accent rules:

```css
.settings-segmented {
    display: inline-flex;
    padding: 3px;
    border-radius: var(--r-pill);
    background: var(--field);
}

.settings-segment {
    height: calc(var(--ctl) - 6px);
    padding: 0 var(--sp-4);
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-sm);
    cursor: pointer;
    transition: background-color 130ms var(--ease), color 130ms var(--ease);
}

.settings-segment:hover { background: var(--hover); color: var(--text-bright); }
.settings-segment:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.settings-segment.is-active { background: var(--accent); color: var(--on-accent); }

.settings-themes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
}

.settings-accent {
    display: inline-flex;
    height: var(--ctl);
    align-items: center;
    gap: var(--sp-2);
    padding: 0 var(--sp-4) 0 var(--sp-2);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--field);
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-sm);
    cursor: pointer;
    transition: background-color 130ms var(--ease), color 130ms var(--ease);
}

.settings-accent:hover { background: var(--field-hover); color: var(--text-bright); }
.settings-accent:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.settings-accent.is-active { background: var(--accent-container); color: var(--text-bright); box-shadow: inset 0 0 0 2px var(--accent); }

.settings-accent-dot {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--swatch-dark);
    box-shadow: inset 0 0 0 1px var(--border-3);
}

:root[data-appearance="light"] .settings-accent-dot { background: var(--swatch-light); }
```
  - Mobile rules keep working (rail tabs scroll horizontally).

- [ ] **Step 4: Run tests.** `npm run test:node` — Expected: PASS; `node --check assets/js/b.settings.js`.

- [ ] **Step 5: Verify behavior and visuals.** Open Settings → Appearance. Click Light → page flips instantly without reload, `localStorage.breeze_settings` has `"appearance":"light"`; click System → follows OS (`resize_window colorScheme` to flip and confirm live switching). Click each accent: tab pill/switch/segmented selection change color. Check the dark rail stays dark in light mode with Default accent (active tab is a white pill). Screenshot light + dark, plus 375px.

- [ ] **Step 6: Commit.**

```bash
git add index.html assets/js/b.settings.js assets/css/settings.css
git commit -m "Restyle settings with appearance and accent controls" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Dropdowns and motion

**Files:**
- Modify: `assets/css/dropdowns.css`, `assets/js/b.dropdown.js`, `assets/css/motion.css`
- Test: `assets/js/b.dropdown.test.js` (only if it asserts menu classes)

- [ ] **Step 1: Menu scope.** In `b.dropdown.js` where the menu is created, change `menu.className = "dropdown-menu";` to `menu.className = "dropdown-menu surface-dark";`. Run `node --test assets/js/b.dropdown.test.js`; if it asserts the exact class string, update the expectation to match.

- [ ] **Step 2: Rewrite `dropdowns.css` declarations:**
  - `.dropdown-trigger`: `border-radius: var(--r-pill)`, `padding: 0 var(--sp-4)`, `background: var(--field)`, hover/open `var(--field-hover)`, `:focus-visible { box-shadow: inset 0 0 0 2px var(--accent) }`.
  - `.dropdown-chevron` color `var(--text-muted)`; open → `var(--text-bright)`.
  - Menu:

```css
.dropdown-menu {
    position: fixed;
    z-index: 324950;
    padding: var(--sp-2);
    border-radius: var(--r-md);
    background: var(--menu-bg);
    backdrop-filter: blur(16px);
    -webkit-backdrop-filter: blur(16px);
    box-shadow: var(--elev-2), inset 0 0 0 1px color-mix(in srgb, var(--text-bright) 8%, transparent);
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--border-2) transparent;
    transform-origin: top center;
}
```
  - `.dropdown-option`: `min-height: var(--ctl-sm)`, `border-radius: var(--r-pill)`, `padding: 0 var(--sp-3)`, color `var(--text-2)`; `.is-highlighted { background: var(--hover); color: var(--text-bright) }`; `.is-selected { background: var(--accent); color: var(--on-accent) }` and `.is-selected.is-highlighted { background: var(--accent) }`; `.dropdown-check { color: inherit }`.

- [ ] **Step 3: Motion.** In `motion.css` only change timing curves to `var(--ease)`-based equivalents for `motion-pop-in` usage if desired; no structural change. Keep all selectors (the `.search-light*` aren't referenced there). Remove nothing else.

- [ ] **Step 4: Verify.** Open a dropdown (Settings → Font), light + dark: dark blurred menu, selected option an accent pill. Keyboard arrows still highlight. Screenshot.

- [ ] **Step 5: Run tests and commit.**

```bash
npm run test:node
git add assets/css/dropdowns.css assets/js/b.dropdown.js assets/js/b.dropdown.test.js assets/css/motion.css
git commit -m "Restyle dropdowns with translucent dark menus" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Cleanup and final verification

**Files:**
- Modify: `assets/css/*.css` (remove retired tokens), `README.md` (if it mentions icons/themes), `index.html`
- Delete: `assets/icons/css`, `assets/icons/webfonts`, `fa_pro.sh`

- [ ] **Step 1: Retire legacy names.** Run `grep -rn "accent-2\|accent-muted\|text-accent" assets/css index.html assets/js` and replace remaining uses: `--accent-2` → `--text-2` (secondary text) or `--accent` (selected/active), `--accent-muted` → `--text-muted`, `--text-accent` → `--on-accent`. Then delete the three alias lines and the "Retired names" comment from the derived-token rule in `index.css`. Re-run the grep — Expected: no output.

- [ ] **Step 2: Remove Font Awesome.** Confirm nothing references it: `grep -rn "icons/css\|icons/webfonts\|fa_pro\|fa-\b" . --include=*.html --include=*.css --include=*.js --include=*.md --include=*.ts --include=*.json -l | grep -v node_modules`. Then:

```bash
git rm -r assets/icons/css assets/icons/webfonts fa_pro.sh
```

- [ ] **Step 3: Find leftover hard-coded colors.** `grep -rn "#[0-9a-fA-F]\{3,6\}\|rgba(" assets/css/*.css | grep -v "colors/"` — every remaining hit must be intentional (game art overlays, `#000` iframes, direct-game close button). Convert any other to tokens.

- [ ] **Step 4: README.** If `README.md` has a themes/icons section, add one short paragraph: themes are accents; appearance is Light/Dark/System; icons come from `assets/icons/lucide/sprite.svg` rebuilt with `npm run build:icons`.

- [ ] **Step 5: Full verification.** Run `npm run check` — Expected: PASS (add `node --check assets/js/b.appearance.js && node --check assets/js/b.icons.js` to the `check` script in `package.json` first). Then a final visual pass in the browser pane over every surface (home, browser with 3 tabs, games, settings all 5 sections, dropdown, error bar via forcing `.browser-error` visible) at 1280px and 375px, light and dark, with `default` and `ocean` accents. Read the console for errors (`read_console_messages onlyErrors`). Fix anything off in the owning stylesheet.

- [ ] **Step 6: Commit.**

```bash
git add -A assets index.html README.md package.json fa_pro.sh
git commit -m "Remove Font Awesome and retired color tokens" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
(`git add -A` is scoped to explicit paths here so `.claude/launch.json` stays untracked; confirm with `git status` that nothing else is staged.)

---

## Self-Review

- **Spec coverage:** appearance model (T1, T2), accent files + neutrals + dark rails (T3, T6, T9, T10), shape/spacing/elevation tokens (T3, applied T5–T10), icons (T4, T11 removal), surfaces nav/home/browser/games/cloud/settings/dropdowns (T5–T10), tests + visual verification (every task, T11), commit order (matches spec), selector stability (all tasks keep selectors). Spec detail "grid becomes a neutral, very faint pattern" is covered by Task 3's neutral `--tint-faint` and Task 5 leaving `.grid` on that token; "remove glow JS" covered in T5. The spec said accent files define `--accent-2/--accent-muted`; this plan instead makes secondary/muted text neutral tokens (`--text-2`, `--text-muted`) — an intentional refinement that keeps tinted text out of surfaces, consistent with the spec's "no hue in backgrounds" goal.
- **Placeholders:** none; every code step has code or exact token/value instructions.
- **Type consistency:** `APPEARANCES`, `resolveAppearance`, `readAppearanceChoice`, `readAccent`, `applyAppearance`, `applyAccent`, `initAppearance`, `window.breezeAppearance.sync`, `icon(name, className)`, `window.breezeIcons.icon` are used identically across tasks.
- **Review Focus:** each line maps to a test (T1 legacy load, T2 hostile storage, T3 contrast, T4 sprite coverage) or an explicit visual check (dark rail with default accent).
