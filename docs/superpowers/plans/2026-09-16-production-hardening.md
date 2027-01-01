# Breeze Production Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the anonymous single-VPS deployment with trustworthy client identity, persistent Cloud abuse controls, a single-instance lease, readiness reporting, and graceful Stratus shutdown.

**Architecture:** A focused Bun SQLite guard owns durable rate events and the process lease. The Bun HTTP shell resolves client identity once, applies the guard before Cloud creation, reports readiness, and coordinates shutdown with the existing Stratus core.

**Tech Stack:** Bun 1.3+, TypeScript, `bun:sqlite`, Bun HTTP/WebSocket server, Node and Bun test runners.

**Spec:** `docs/superpowers/specs/2026-09-16-production-hardening-design.md`

## Global Constraints

- Keep Breeze anonymous; add no login or account UI.
- Preserve the working Cloud protocol and the separately proxied `/socket/` Wisp service.
- Target one Breeze process on one VPS, behind a reverse proxy.
- Default persistent database path: `data/breeze.sqlite`; override directory with `BREEZE_DATA_DIR`.
- Default creation limits: 12 per client and 120 globally per 600 seconds.
- Graceful shutdown budget: five seconds.
- Do not alter the upstream disposable-account workflow or release/CI workflow.

---

### Task 1: Persistent production guard

**Files:**
- Create: `server/guard.ts`
- Create: `server/guard.test.ts`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `createProductionGuard(options): ProductionGuard`.
- `ProductionGuard.allowCloudCreate(clientId)` returns `{ allowed: boolean; retryAfter: number }`.
- `ProductionGuard.ready()` returns whether SQLite is writable and this process owns the lease.
- `ProductionGuard.close()` releases the lease and closes SQLite.

- [ ] Write failing Bun tests using temporary databases for per-client rejection, global rejection, window expiry, persistence after reopen, lease exclusion/expiry, and close/reacquire.
- [ ] Run `bun test server/guard.test.ts` and confirm the missing-module failure.
- [ ] Implement SQLite schema initialization, salted client hashes, atomic cleanup/count/insert, lease acquisition and heartbeat, readiness probe, and idempotent close.
- [ ] Add `data/` to `.gitignore`.
- [ ] Run `bun test server/guard.test.ts` and confirm all guard tests pass.

### Task 2: Trusted client identity and HTTP integration

**Files:**
- Modify: `server.ts`
- Modify: `server.test.ts`

**Interfaces:**
- Produces: `resolveClientId(req, server, trustProxy): string`.
- Consumes: `ProductionGuard.allowCloudCreate`, `ProductionGuard.ready`.
- Adds: `GET /readyz` and guarded `POST /api/cloud/createSession`.

- [ ] Add failing tests proving forwarding headers are ignored by default, only overwritten `X-Real-IP` is used in trusted-proxy mode, `/readyz` returns 200/503 from guard state, and rejected Cloud creation returns 429 plus `Retry-After` without entering Stratus.
- [ ] Run `STRATUS_DISABLE_POOL_WARM=1 bun test server.test.ts` and confirm those assertions fail.
- [ ] Pass the Bun server into identity resolution, intercept Cloud creation before Stratus, and add readiness routing.
- [ ] Default `HOST` to `127.0.0.1`; parse `TRUST_PROXY` explicitly.
- [ ] Run `STRATUS_DISABLE_POOL_WARM=1 bun test server.test.ts` and confirm all server tests pass.

### Task 3: Awaited Stratus shutdown and process lifecycle

**Files:**
- Modify: `server/stratus/core.cjs`
- Modify: `server/stratus/index.ts`
- Modify: `server/stratus/index.test.ts`
- Modify: `server.ts`
- Create: `server.lifecycle.test.ts`

**Interfaces:**
- Produces: `shutdownStratusSessions(reason): Promise<void>`.
- Production signal handling marks readiness false, calls `server.stop()`, drains Stratus, releases the guard, and force-stops after five seconds.

- [ ] Add a failing Stratus test that seeds local sessions with fake sockets/timers and verifies bulk shutdown empties the session map and closes sockets without live network access.
- [ ] Change `killSession` to return the upstream stop promise and add `shutdownAllSessions`; export it through the TypeScript adapter.
- [ ] Add a process-level test that starts the server with a temporary data directory, verifies `/readyz`, sends `SIGTERM`, confirms exit code 0, and immediately starts a replacement on the same lease database.
- [ ] Implement an idempotent signal handler with the five-second forced-stop fallback.
- [ ] Run both lifecycle and Stratus tests.

### Task 4: VPS deployment contract and final verification

**Files:**
- Modify: `README.md`
- Modify: `package.json`

**Interfaces:**
- Documents the environment variables, persistent data directory, single-replica rule, probe endpoints, and exact reverse-proxy headers/WebSocket locations.

- [ ] Document `HOST=127.0.0.1`, `TRUST_PROXY=1`, `BREEZE_DATA_DIR`, limit overrides, and Nginx header overwrite rules.
- [ ] Include Nginx locations for the Breeze app/API, `/api/cloud/signal/`, and existing `/socket/` upstream.
- [ ] Add new Bun tests to `npm test` and server files to `npm run check`.
- [ ] Run `npm run check`.
- [ ] Start `npm start` with a temporary data directory, verify `/healthz` and `/readyz`, send `SIGTERM`, and verify a clean immediate restart.

