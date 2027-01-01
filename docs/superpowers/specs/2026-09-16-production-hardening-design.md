# Breeze Production Hardening Design

## Scope

Harden the existing anonymous, single-VPS Breeze deployment without adding login or account UI. The live Cloud stream, upstream account workflow, and release/CI process are outside this change.

The deployment remains one Bun process behind the VPS reverse proxy. `/socket/` remains owned by the existing Wisp service.

## Client identity and proxy trust

The application will stop reading `X-Forwarded-For` unconditionally.

- With `TRUST_PROXY=0` (default), the server uses `Bun.Server.requestIP()` and ignores forwarding headers.
- With `TRUST_PROXY=1`, the server accepts only `X-Real-IP`, which the documented reverse-proxy configuration must overwrite with the connection address. It will not accept an arbitrary client-supplied forwarding chain.
- The production example binds Breeze to `127.0.0.1`, keeping the app port unreachable except through the local reverse proxy. Operators may explicitly override `HOST` for a container/private-network deployment.
- Stratus and general server limits receive the same resolved client identity.

## Persistent Cloud abuse protection

A focused `server/guard.ts` module will use Bun's built-in SQLite driver. Its database defaults to `data/breeze.sqlite` and can be moved with `BREEZE_DATA_DIR`.

Before creating a Cloud session, one atomic transaction will:

1. Delete expired creation events.
2. Count recent events for the resolved client and globally.
3. Reject the request with HTTP 429 and `Retry-After` when a limit is reached.
4. Record an allowed attempt before the expensive account/session workflow begins.

Defaults are 12 creation attempts per client and 120 globally per ten minutes. Environment variables may lower or raise those values. The existing 25-live-session and account-creation ceilings remain a second layer. Client identifiers are salted hashes in SQLite rather than raw IP addresses.

The limiter fails closed: if its database cannot be opened or written, Cloud creation is unavailable and readiness fails, while static browsing can remain online.

## Single-instance lease

The same SQLite database stores a short deployment lease. A process acquires it atomically at startup, refreshes it every five seconds, and considers it stale after twenty seconds. A second Breeze process sharing the data directory fails startup instead of silently splitting in-memory Stratus sessions and WebSockets.

Graceful shutdown releases the lease. A crashed process can be replaced after the lease expires. This protects the intended single-VPS topology; it is not a distributed session system.

## Graceful shutdown

`SIGTERM` and `SIGINT` begin one idempotent shutdown sequence:

1. Mark readiness false and stop accepting new HTTP connections.
2. Reject new Cloud creation attempts.
3. End every local Stratus session, close client/upstream WebSockets, stop timers, and request upstream game termination.
4. Allow up to five seconds for cleanup and in-flight HTTP requests.
5. Force-close remaining server connections, release the instance lease, close SQLite, and exit.

The Stratus core will expose an awaited bulk-shutdown function while retaining the existing immediate cleanup behavior for individual sessions.

## Health and readiness

- `/healthz` remains a process-liveness check.
- `/readyz` returns 200 only while the process is accepting work, owns the instance lease, and can read/write its protection database.
- `/readyz` returns 503 during startup failure or shutdown and contains no sensitive diagnostics.

The readiness endpoint does not create a remote Stratus account or game session. It verifies local ability to accept Cloud work; upstream availability remains visible through normal session errors and logs.

## Browser and CSP boundary

Breeze stays anonymous and stores no server credential in the browser. The broad script/frame policy required by Scramjet remains limited to the app response. The same-origin Stratus embed retains its separate policy without `unsafe-eval`.

True hostile-page origin isolation would require moving the proxy runtime onto a separate origin and changing deployment DNS. That is intentionally not introduced in this single-VPS hardening pass because it would change the browser architecture and deployment contract.

## Deployment documentation

README guidance will include:

- a persistent writable `BREEZE_DATA_DIR`;
- `HOST=127.0.0.1` and `TRUST_PROXY=1` for local Nginx;
- Nginx overwriting `X-Real-IP` and `X-Forwarded-For` instead of appending untrusted values;
- WebSocket upgrade settings for `/api/cloud/signal/` and the existing `/socket/` Wisp route;
- a single Breeze replica using one data directory;
- `/healthz` and `/readyz` probe meanings.

## Testing

- Unit-test trusted and untrusted client-IP resolution.
- Red/green-test per-client, global, expiry, persistence, fail-closed, and lease behavior using temporary SQLite databases and a controllable clock.
- Test `/readyz`, 429 responses, and `Retry-After` through the actual app handler.
- Test Stratus bulk shutdown releases all sessions and timers without contacting live upstream services.
- Spawn the production process, verify liveness/readiness, send `SIGTERM`, and confirm a clean exit plus immediate restart using the same database.
- Run the complete existing Node and Bun suites.

