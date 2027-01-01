# Stratus Cloud Integration Implementation Plan

> Execute this plan in the current workspace while preserving unrelated user changes.

**Goal:** Launch playable Stratus Cloud sessions inside Breeze from the existing games page, with one production Bun process serving the frontend and Cloud adapter.

**Architecture:** Restore the final pre-rewrite Stratus adapter, place a hardened Bun HTTP shell around it, and add a small browser-side session controller. Keep Wisp external at `/socket/`; do not attempt to bundle or replace it.

**Runtime:** Bun, TypeScript, `ws`, browser JavaScript/CSS, Node and Bun test runners.

## Task 1: Restore and characterize the Stratus adapter

**Files:**
- Add `server/stratus/index.ts`
- Add `server/stratus/core.cjs`
- Add `server/stratus/public/e.html`
- Add `server/stratus/index.test.ts`

1. Restore the files from commit `ffe0edb`, the last implementation before the rewrite.
2. Run its tests with `STRATUS_DISABLE_POOL_WARM=1` and record any compatibility failures.
3. Make only compatibility or boundary fixes needed by the current application.

## Task 2: Replace the start path with a hardened Bun server

**Files:**
- Add `server.ts`
- Modify `package.json`
- Modify lock files
- Modify or replace `server.test.js`

1. Add failing coverage for health, security headers, the Cloud catalog, API 404 behavior, and static path restrictions.
2. Implement Bun routing for `/healthz`, `/api/client-errors`, `/api/cloud/games`, Stratus requests, Stratus WebSocket upgrades, and allowlisted static files.
3. Apply the strict application CSP normally and a narrowly relaxed CSP to the Stratus embed response.
4. Set `npm start` to `bun run server.ts`; add the pinned `ws` dependency.
5. Run server and adapter tests.

## Task 3: Add a tested browser-side Cloud lifecycle

**Files:**
- Add `assets/js/b.cloud.session.data.js`
- Add `assets/js/b.cloud.session.data.test.js`
- Add `assets/js/b.cloud.session.js`

1. Write failing tests for NDJSON split across arbitrary network chunks and trailing buffered data.
2. Implement the parser as a dependency-free CommonJS/browser module.
3. Implement create, queue, start, embed, ping, refresh, fullscreen, quit, abort, and unload behavior.
4. Expose one narrow controller at `window.breezeCloudSession`.

## Task 4: Integrate the in-app player with the games page

**Files:**
- Modify `assets/js/b.games.js`
- Add `assets/css/cloud-player.css`
- Modify `assets/css/games.css`
- Modify `index.html`

1. Make Cloud cards invoke the session controller and remove preview/disabled presentation.
2. Load `/api/cloud/games`, retaining a static JSON fallback for static-only development.
3. Add a responsive full-window player with explicit loading, error, active, and closing states.
4. Load the controller before the games module and include the player stylesheet.

## Task 5: Verify the integrated product

1. Run all Node browser-data and server tests.
2. Run Bun adapter tests with pool warming disabled.
3. Run syntax checks.
4. Start the production command with pool warming disabled and smoke-test `/healthz`, `/api/cloud/games`, forbidden static paths, and the home page.
5. Inspect the games and player UI in the collaborative preview. Do not claim a live remote stream unless an upstream Stratus session was actually established.

