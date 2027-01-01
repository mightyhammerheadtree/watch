# Bundled Extensions (Sapphire + uBlock Origin Lite)

## Summary

Proxied tabs run Chrome extensions through `@x8r/sapphire`, a Scramjet plugin
that emulates the `chrome.*` APIs. Breeze bundles uBlock Origin Lite and
installs it automatically. There is no extensions manager UI.

## Decisions

- Sapphire ships TypeScript source, so `scripts/build-sapphire.mjs` bundles it
  with esbuild into `assets/vendor/sapphire.mjs`, the same way the other vendored
  modules work. Nothing from `node_modules` is served at runtime. The bundle
  imports `ManagedPlugin` from the already-vendored
  `/assets/vendor/scramjet-utils.mjs` so there is one shared class.
- uBlock Origin Lite 2026.1006.1931 (Manifest V3, official
  `uBlockOrigin/uBOL-home` release `uBOLite_..chromium.zip`) lives at
  `assets/extensions/ublock-origin-lite.zip`. `assets/extensions/bundled.json`
  records its version and sha256, and a test checks both against the real file.
- `assets/js/b.extensions.js` installs bundled extensions once:
  - A per-browser marker in localStorage (`breeze_extensions`) records the
    installed version and Sapphire extension id.
  - It installs when there is no marker, the bundled version differs, or the
    extension is missing from Sapphire's IndexedDB store (cleared site data).
  - The download is verified against the recorded sha256 before install.
  - Failures are logged and never block browsing; the marker is only written
    after a successful install, so the next load retries.
  - The install filename is constant so Sapphire derives the same extension id
    across versions and a version bump replaces the install.
- `b.browser.js` creates one `Sapphire` after the Scramjet controller is up,
  with host bindings backed by its tab model, and adds
  `sapphire.createPlugin(tab.id)` to every proxied frame. If Sapphire fails to
  start the tab loads without it.

## Non-goals

- Extensions manager UI, toolbar buttons, popups, installing from files or the
  Web Store.
- Wiring `chrome.notifications`, side panels, or context menus into the UI.

## Testing

Unit tests cover the install logic (fresh, up to date, version bump, missing
from IndexedDB, failure, checksum mismatch, unusable storage) and that
`bundled.json` matches the zip. A manual browser check confirms uBOL installs
and appears in Sapphire's registry with no console errors.

## Toolbar Button and Popup

- Each enabled extension gets a button left of fullscreen, using its own icon,
  title and badge. A click opens its popup in a frame under the button.
- The popup sizes itself to its page like Chrome's: it is measured at the
  narrowest width for the natural width, then at that width for the height,
  within 200x60 and 800x600 and what the window leaves. Its height is polled
  while open so content that grows or shrinks stays snug. `ResizeObserver` does
  not fire across documents here, so it is not used.
- Clicks inside a proxied iframe never reach Breeze, so while a popup is open a
  transparent shield covers the page area; a click on it closes the popup.
  Escape and clicks elsewhere on the toolbar also close it.
