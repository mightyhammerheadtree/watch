# Stratus Cloud Integration Design

## Goal

Make the existing Cloud source playable inside Breeze while preserving the current games page and production hardening. `npm start` must launch the static application and the Stratus HTTP/WebSocket adapter together under Bun.

## Runtime boundary

- Bun serves the Breeze shell, static assets, health and client-error endpoints, and `/api/cloud/*`.
- The proven Stratus adapter is restored from the last pre-rewrite implementation (`ffe0edb`) instead of being reimplemented.
- `/api/cloud/signal/:sessionId` is upgraded by the Bun server and relayed by the adapter.
- `/socket/` is intentionally not implemented by Breeze. Production continues to reverse-proxy that path to the Wisp service already running on the VPS; local development continues to use the configured Anura endpoint.
- The application default static root is the repository root. Static serving uses an allowlist so source, Git metadata, environment files, and server internals cannot be downloaded.

## User experience

Cloud remains a source in the styled games-source picker. Selecting it loads the local Cloud catalog progressively. Cloud cards are normal clickable cards, not disabled previews.

Opening a Cloud game creates a full-window in-app player above the games page. The player shows concrete connection progress, then embeds the Stratus stream. Its compact toolbar provides refresh, fullscreen, and end-session controls. Closing the player returns to the games page rather than opening a browser tab.

## Session lifecycle

1. POST the selected `game_key` to `/api/cloud/createSession`.
2. Consume the streamed NDJSON response and show its status messages.
3. If queued, poll `/api/cloud/getQueue` until the session is ready.
4. Start the game through `/api/cloud/startGame`.
5. Embed `/api/cloud/embed?id=<sessionId>` in the player iframe.
6. Ping `/api/cloud/pingSession` every 15 seconds.
7. On end, navigation, or unload, call `/api/cloud/quitSession`; unload uses `sendBeacon` as a best-effort fallback.

Only one Cloud session may be active in a tab. Starting another first ends the current one. Failed or aborted setup never leaves the loading UI pretending the game is ready.

## Production behavior

The Bun server retains the existing security headers, `/healthz`, client-error ingestion with rate limiting, SPA fallback, and no-cache service-worker handling. The embedded player receives a route-specific CSP because the restored Stratus client contains inline bootstrap code and requires WebSocket/WebRTC media connections.

The server logs actionable failures without logging credentials or full session payloads. Cloud catalog loading falls back to the static JSON file for static-only development, while production serves it from `/api/cloud/games`.

## Verification

- Unit-test fragmented NDJSON parsing and Cloud catalog behavior.
- Run the restored adapter tests with pool warming disabled.
- Test production HTTP headers, health checks, static-file restrictions, and API behavior.
- Smoke-start the Bun process and request `/healthz` and `/api/cloud/games`.
- Verify the games page visually and exercise the Cloud card/player flow up to the external Stratus service boundary.

