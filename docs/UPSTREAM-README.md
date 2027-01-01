# breeze

A browser and games shell with an integrated Stratus cloud player.

## Requirements

- Bun 1.3 or newer
- Node.js 22.18 or newer (Vite, and the unit tests that read `src/lib/settings.ts`)
- Install dependencies with `npm install`
- A production reverse proxy that serves Wisp at `/socket/`. Settings > Proxy >
  Transport switches the Wisp client between Epoxy (default) and libcurl for
  both proxy engines; it applies on reload.

## Run

```sh
npm run dev
```

Vite serves the React app on `localhost:5173` with hot reload, starts the Bun
server (`server.ts`) on `127.0.0.1:3000` alongside it, and proxies `/api`,
`/games`, `/blox`, `/healthz` and `/readyz` to it. The Bun server restarts when
`server.ts` or a file in `server/` changes, keeps its dev data in `.dev-data/`,
and stops with Vite. Set `BREEZE_API` to proxy to a server running elsewhere
instead; then none is started.

For production, `npm run build` writes the app to `dist/` and Bun serves it:

```sh
npm run build
STATIC_DIR=dist npm start
```

The server listens on `127.0.0.1:3000` by default. Override it with `HOST` and
`PORT` only when the app is otherwise isolated by a container or private
network. It serves the app, applies production security headers, keeps
`index.html` and `sw.js` revalidation-safe, exposes `/healthz`, and records a
rate-limited sample of uncaught browser errors in the process logs.

The same process also serves the Cloud catalog and Stratus session API at
`/api/cloud/*`. Cloud cards open a full-window player inside Breeze and clean up
their remote session when the player closes.

To run the production process with PM2:

```sh
pm2 start ecosystem.config.js
pm2 save
```

The ecosystem file runs exactly one Bun process in fork mode and gives Breeze
seven seconds to complete its graceful shutdown before PM2 forces termination.
If PM2 cannot find Bun in its service environment, set `BUN_BIN` to the absolute
path returned by `command -v bun` before starting the ecosystem file.

Development on localhost uses `wss://anura.pro/`. Production uses the
same-origin `/socket/` endpoint configured on the VPS.

## Production configuration

Breeze is designed to run as one process behind the VPS reverse proxy. Keep its
data directory persistent across deployments:

```sh
HOST=127.0.0.1 \
PORT=3000 \
STATIC_DIR=dist \
TRUST_PROXY=1 \
BREEZE_DATA_DIR=/var/lib/breeze \
npm start
```

`TRUST_PROXY=1` trusts only `X-Real-IP`. The proxy must overwrite that header;
never pass through a value supplied by the browser. Keep port 3000 private so a
client cannot bypass the proxy and supply its own header.

Cloud creation attempts are stored in SQLite at
`$BREEZE_DATA_DIR/breeze.sqlite`. Defaults are 12 attempts per client and 120
globally per 600 seconds. They can be tuned with:

- `CLOUD_CREATE_LIMIT_PER_IP`
- `CLOUD_CREATE_GLOBAL_LIMIT`
- `CLOUD_CREATE_WINDOW_SECONDS`

The same database holds a short process lease. Run exactly one Breeze process
against a data directory; a second process exits instead of splitting live
WebSocket sessions.

`/healthz` reports process liveness. `/readyz` reports whether the process owns
the lease, its protection database is available, and it is accepting work.

Accounts live in `$BREEZE_DATA_DIR/accounts.sqlite`; back that file up. See
[Accounts](#accounts).

The newest signed loader manifest is kept in
`$BREEZE_DATA_DIR/release-<owner>__<repo>.json`. Set `GITHUB_TOKEN` (any token
that can read the public mirror) to poll GitHub for it every 30 seconds rather
than every 5 minutes. See [The loader mirror](#the-loader-mirror).

### Caddy

Caddy handles WebSocket upgrades automatically. Use a `route` block so the
Wisp path is matched before the Breeze catch-all while preserving the original
`/socket/` path:

```caddyfile
breeze.example.com {
    route {
        reverse_proxy /socket/* 127.0.0.1:6001

        reverse_proxy 127.0.0.1:3000 {
            header_up X-Real-IP {remote_host}
            header_up X-Forwarded-For {remote_host}
        }
    }
}
```

Replace `breeze.example.com` with the real domain and adjust port 6001 to the
existing Wisp listener. The Breeze catch-all automatically carries WebSocket
upgrades for `/api/cloud/signal/`. On deployment, send `SIGTERM` to the old
process; Breeze becomes unready, closes Stratus sessions, releases its lease,
and then exits.

## Update

On the server, `bun run update` pulls the latest code (fast-forward only),
syncs the submodules, installs dependencies, rebuilds and restarts the movies
service container, updates the Roblox engine, rebuilds `dist/`, and restarts the
`breeze` PM2 process if one is running. It refuses to run when tracked files have
local changes. It needs Docker with the compose plugin, usable by the deploy user.

## Movies

Movie and TV stream lookups and their playback proxy run in a separate container
built from `vendor/movies` (`movies.compose.yml`), because the scrapers execute
the streaming sites' own JavaScript, which `node:vm` cannot contain. The container
is read-only, unprivileged, listens on `127.0.0.1:3100` only, and receives no
secret but `TMDB_API_KEY` (read from `.env`). `server/movies.ts` fronts it under
`/api/movies/` with rate limits and the private-address guard; set `MOVIES_API` to
move it elsewhere. Start it by hand with
`docker compose -f movies.compose.yml up -d --build`.

## Roblox

The island's roblox item opens roblox.com in a browser tab, always on Scramjet
2 (the Scramjet 1.1.0 setting does not apply to it), with a short guide to
signing in there. Play on roblox.com then opens `/blox/`, which runs Roblox's
own browser client (binary type `WebClientApp`, an Emscripten build), served
from this server:

- `bun run fetch:webblox [version-…]` pulls the engine from
  `setup.rbxcdn.com/webclient/` into `vendor/webblox/engine/` (about 220 MB,
  ignored by git), with a gzip copy of `WebClient.wasm` and the flags of that
  moment pinned in `PinnedFlags.json`. Without an argument it takes the current
  production version. A file the engine asks for that is missing from disk is
  fetched from the same CDN folder.
- `server/blox.ts` serves `webblox/` (the host page, `host.js`, the relay
  service worker `sw.js`) and the engine, cross-origin isolated: the engine
  needs `SharedArrayBuffer`.
- Every request the engine makes to Roblox goes through `sw.js` to the page,
  which sends it over Wisp with epoxy (TLS ends in the browser) and keeps the
  cookies in localStorage. Game traffic is WebTransport straight to
  `*.qdmux.roblox.com`, not through Wisp.
- Joining needs a session. The page takes `.ROBLOSECURITY` from the in-app
  browser's cookie jar: sign in to roblox.com there with the email one-time
  code (other sign-in methods fail through the proxy). Pasting the cookie works
  too. `/blox/` must share the app's origin for the first way.
- The SVG/CDN build ships its own copy of `webblox/` as `blox/` next to the app,
  so Play never opens the backend as a page (a filter may block that while
  still letting the app reach it in the background), and the session is shared
  as above. Its `index.svg` registers `sw.js?standalone`, which then serves the
  page with the isolation headers a static host doesn't send and fetches the
  engine from the backend's `/blox/engine/` (CORS, so the CDN origin must be in
  `cors.json`). The backends it may use are baked in from `backends.json`.
- Without `?placeId=` the page is a small launcher: search, or paste a game link.
  `&gameInstanceId=` joins one server of the place.
- Pressing Play (or Join on a server or a friend) on roblox.com in the browser
  opens `/blox/` on that game in a new window instead of trying to start the
  desktop app (`src/pages/browser/blox.ts`, a frame plugin ported from Lucide).
  Only Scramjet 2 tabs have it, which the roblox item's tab always is.

## Accounts

Settings → Account signs in with a username and a password (no email). A
signed-in user has a display name, a bio, a profile picture and a banner, and
three cloud save slots. Everything is served by `server/accounts.ts` under
`/api/account/`, from one SQLite file.

- Passwords are bcrypt hashes. Sign-in is a bearer token kept in localStorage
  (`breeze_account`); the server stores only its SHA-256, and a session lasts 90
  days from its last use. Sign-in and sign-up are limited to 10 tries a minute
  per client, new accounts to 5 an hour.
- Pictures are cropped and re-encoded to WebP (JPEG on Safari) in the browser
  before upload, 256×256 and 1200×400, so the server only checks the size
  (256 KB / 1 MB) and that the bytes are a PNG, JPEG, GIF or WebP. Profiles are
  public at `/api/account/users/<name>`, pictures at `…/avatar` and `…/banner`.
- A cloud save (`src/lib/cloudsave.ts`) is a gzip snapshot of this origin's
  localStorage keys and IndexedDB databases for one slot: **Games** (everything
  that isn't breeze's own, which is where games and proxied sites keep their
  progress), **Browser** (bookmarks and the proxy's cookie jar) and **Settings**
  (the rest of the `breeze*` keys). The sign-in, installed extensions, the
  custom background and download caches (`UnityCache` and the like) are never
  saved. Load writes the save over this device's data for that slot and
  reloads. A save is at most 8 MB, and an account has at most 10 slots.

## Chat

A Discord-style chat at `#/chat` (`server/chat/`, `src/pages/chat/`, wire types
in `src/lib/chat-protocol.ts`). It needs an account. Messages, servers, roles
and moderation live in `accounts.sqlite` next to the accounts; uploads are in
`$BREEZE_DATA_DIR/chat-files/`. The live connection is one WebSocket at
`/api/chat/gateway`, carried by the same proxy route as everything else.

- **Voice and video** use [LiveKit](https://livekit.io). Set `LIVEKIT_URL`
  (the `wss://` address browsers reach), `LIVEKIT_API_KEY` and
  `LIVEKIT_API_SECRET`; without them chat works and calls say voice isn't set
  up. `LIVEKIT_URL=same-origin` serves LiveKit on whatever host breeze was
  reached on: proxy `/rtc*` to LiveKit, and this server talks to it at
  `LIVEKIT_API_URL` (default `http://127.0.0.1:7880`). Point LiveKit's webhook
  at `/api/chat/voice/webhook` on breeze so
  people who drop out of a call leave it in breeze too, and anyone who joins
  LiveKit without joining the call in breeze is removed within 30 seconds.
  Without the webhook a check every minute does the removing. School networks
  often block UDP, so enable LiveKit's TURN on TLS port 443.
- **Limits**: the gateway closes a socket with code 4005 when it sends more
  than 120 frames a minute, identifies more than 10 times a minute, or changes
  presence or voice state too fast; the client reconnects with backoff.
- **Home server**: `BREEZE_HOME_GUILD` accepts a guild id or a live invite
  code. Every account joins that server on first connection, existing accounts
  included. Someone who leaves or is banned isn't added again.
- **Staff**: `BREEZE_OWNERS=name1,name2` makes those usernames owners: every
  site-wide staff permission, and nobody can suspend or edit them. They hand
  out permissions from the shield at the bottom of the server rail, which only
  staff see; staff can only give or take permissions they hold.

- **Chat feature switches**: staff with the Chat Features permission can disable
  image/file uploads, voice/video, DMs, server creation, invites, polls,
  reactions, custom emoji and icons from breeze staff → Chat Features. Changes
  are enforced by the server and reach connected clients immediately.
- **Channel order**: members with Manage Channels can drag channels between
  categories and reorder channels or categories in the sidebar.
- **Bans**: device bans use a random ID the browser keeps, and network bans
  use the request IP. Both are stored as salted hashes. Network bans expire
  after a week, because they catch everyone behind that IP. Behind a proxy,
  `TRUST_PROXY=1` is required, or every user shares the proxy's IP.

Moderation inside a server is in Server Settings → Reports, Members, AutoMod,
Audit Log and Bans, and in slash commands that only show to people allowed to
use them: `/warn /timeout /untimeout /kick /ban /unban /purge /slowmode /lock
/unlock /role`.

## Verify

```sh
npm run check
```

That runs the type check, the Vitest and node unit tests, the server tests and a
syntax check of the classic head scripts.

## Appearance

Surfaces are neutral in every theme. Settings → Appearance picks Light, Dark or
System, and an accent color (the theme) used for selected and active items. Each
accent is a file in `assets/css/colors/`, applied by `b.appearance.js` before
first paint.

Navigation is a floating island at the bottom of the page. Games opens as a sheet
from the island.

Interface icons are Discord's own, drawn by `<Icon/>` in `src/ui/Icon.tsx` from
`assets/icons/discord/sprite.svg`. The glyphs live in `scripts/discord-icons.json`
(keyed by Discord component name); to add an icon, map a sprite id to one of them
in `ICONS` in `scripts/build-icons.mjs`, rebuild the sprite with
`npm run build:icons` and add the name to `ICON_NAMES` in `Icon.tsx`.

## Extensions

uBlock Origin Lite is bundled in `assets/extensions/` and installs itself the
first time the in-app browser opens; its toolbar button sits next to
fullscreen. Extensions run through `@x8r/sapphire`, bundled into
`assets/vendor/sapphire.mjs` with `npm run build:sapphire`. To update uBlock,
replace the zip and update the version and sha256 in
`assets/extensions/bundled.json`; installed copies upgrade on the next load.

## SVG / CDN build

`bun run build:svg` packs the app into `svg/index.svg` (an XHTML page inside an
SVG `<foreignObject>`) plus its assets, so it can be served from a deep CDN path
such as `https://cdn.jsdelivr.net/gh/<user>/<repo>@<ref>/index.svg`. The app ships
there as one classic script, since module scripts don't run inside a
`<foreignObject>`. It also writes `svg/index.html`, the same page for hosts that
serve HTML (S3). `svg/` is ignored by git: push it to the repo your CDN reads
from.

The API and Wisp hosts the page talks to are listed in
[`backends.json`](backends.json), as named profiles. They are baked in at build
time, so flags for them are rejected.

```jsonc
{
  "default": "prod",
  "backends": {
    "prod": {
      "pool": [   // first host answering /healthz wins; [0] is used until then
        { "api": "https://a.example.com", "wisp": "wss://a.example.com/wind/" },
        { "api": "https://b.example.com", "wisp": "wss://b.example.com/wind/" }
      ]
    },
    "same-origin": { "api": "", "wisp": "" }
  }
}
```

```sh
bun run build:svg -- --list              # show profiles
bun run build:svg -- --profile prod      # build one (the -- is required)
bun run build:svg -- --skip-build        # reuse dist/ from the last bun run build
```

The build refuses placeholder hosts (`*.example`, `REPLACE-ME`) and fails if any
root-absolute path would survive in the output, since those 404 on a CDN.

Every request the page makes to `/api/...` (fetch, XHR, beacons) is sent to the
backend host instead of the CDN, so no code has to know which build it is in.

Each backend must allow the CDN origin, or every request is blocked. Allowed
origins live in [`cors.json`](cors.json), which the server reads at startup
(restart after editing). An entry may use `*.` for any subdomain, and the
`CORS_ORIGINS` env var (comma-separated) is merged in:

```json
{ "origins": ["https://cdn.jsdelivr.net", "https://*.s3.amazonaws.com"] }
```

Wisp has to be reachable at the `wisp` URL you list (the app defaults to `/wind/`
on its own host). The in-app Wisp setting still overrides it.


### Publishing

```sh
bun run deploy:svg -- prod
```

Builds the profile, then force-pushes `svg/` to the repo named by the profile's
`"cdn"` url (`https://cdn.jsdelivr.net/gh/<user>/<repo>@<branch>/`) as an
orphan commit, and purges jsDelivr's cached copies of what links point at. The
mirror must be a separate repo: the script refuses to push over this one. Pass
`--no-build` to publish the existing `svg/`, or set `SVG_REPO` / `SVG_BRANCH` to
override the target.

jsDelivr refuses a GitHub repo over 50 MB (every file 403s), so a mirror has to
stay under that.

#### The loader mirror

A profile with a `loader` block (`prod`) is published as a loader mirror: what a
link points at is no longer the build but a small page and a worker that fetch
the current build. A copy of the mirror never goes stale, and nobody who hosts
one has to re-upload anything when breeze is released.

```
index.svg, index.html   the loader's page (scripts/loader/page.js), about 12 KB
q4n.js                  the loader worker (scripts/loader/sw.js) and the wisp prober
                        (scripts/loader/shared.js) in one file, about 27 KB
m.json                  the signed manifest
b/                      the build, exactly as build:svg wrote it
```

```jsonc
"loader": {
  "repo": "breezeontop/svg",   // the repo "cdn" names, read for the manifest and files
  "worker": "q4n.js",          // never change it: every copy registers its worker by this name
  "keys": ["BEhh…"],           // public halves of the release keys a copy trusts
  "wisp": []                   // optional: servers to tunnel through besides the pool's
}
```

**A copy is one file or two.** Someone uploads `index.svg` (or `index.html`)
anywhere, optionally with `q4n.js` beside it, and that is the whole copy:

| | Page and worker | Page alone |
|---|---|---|
| Upload | `index.svg` and `q4n.js` (`image/svg+xml`, `text/javascript`) | `index.svg` |
| Where the app runs | at the copy's own address | in a frame filling the page, from the official link (then githack, then jsDelivr's other hosts) |
| Updates | by itself, every visit | by itself (the framed host is a full copy) |
| With the copy's host gone | still opens for returning visitors | does not |
| With every mirror blocked | loads through a wisp server | cannot load |
| Accounts | only on an origin in `cors.json` | yes: the frame is `cdn.jsdelivr.net` |

A browser takes a service worker only from a JavaScript file at the page's own
address, so a page alone cannot run the app or its proxy itself and shows it
from a host that has both files instead. Should none of the hosts it was built
with answer, it reads the signed manifest (over a wisp server first) and tries
the hosts listed there. Inside that frame the panic key, launch mode and the
tab cloak work through the page around it (`src/lib/loader.ts`). The official
link itself is a copy with both files.

How a copy loads:

1. The page registers the worker, waits for it to have a build, and reloads; a
   returning visitor never sees it, the worker answers the same address with
   the build's own `index.svg`/`index.html`.
2. The worker reads `m.json`: from our API (`/api/release/…`, every API host
   of the pool) and over a wisp server at the same time, also from GitHub's raw
   host and githack, then from jsDelivr's hosts and their mirrors (the newest
   any of them has), then from the copy itself. It checks the signature,
   refuses a manifest older than the build it runs, and refuses a format it
   does not know.
3. Each file is fetched at the commit the manifest names, from jsDelivr,
   githack, GitHub and the rest, then through wisp over plain HTTP, then from
   the copy's own `b/`, its SHA-256 checked every time. A host that fails is
   left alone for 6 hours. Files are kept in Cache Storage by hash.
4. Every request in the worker's scope is answered from that build, so the
   bundle runs unchanged. The build's own worker (Scramjet's) runs inside the
   loader worker as a payload; `build:svg` inlines its `importScripts` for
   that. The Scramjet 1.1.0 engine's worker (`assets/legacy/sw.js`) rides in
   that payload too, since a copy cannot register it (`build:svg` appends it,
   `scripts/loader/legacy-embed.mjs`). The Roblox host page (`blox/`)
   registers a worker of its own, so a copy sends it to the build's files on jsDelivr at the commit; on any other
   origin than `cdn.jsdelivr.net` the Roblox session is not handed over and
   the player signs in there.
5. Every visit (a minute apart at least) also looks for a newer manifest. A new
   build is downloaded in the background and used from the next visit; open
   tabs are offered a reload. After a first load the rest of what the app needs
   (the proxy, fonts, catalogs, about 5 MB) is fetched in the background, so a
   copy keeps working with every mirror gone. Game pictures, the extensions and
   the Scramjet 1.x engine are fetched when used.

The worker file is also started as a SharedWorker by the page and the app: it
asks each wisp server (the `loader.wisp` list, then the pool's) to carry a
plain-HTTP request from this device, and the proxy uses the first that works
instead of the pool's pairing. A Wisp address typed into Settings always wins,
and the worker is told it as well.

**The release key.** `m.json` is `{ "s": signature, "m": manifest }`, signed
with ECDSA P-256. Make the key once:

```sh
bun scripts/loader-key.ts     # writes .release-key.json (gitignored), prints the public key
```

The public key goes in `loader.keys`. **Back up `.release-key.json` somewhere
safe: a copy only takes a build signed by a key it was built with, so without
that file no copy out there can ever be updated again.** `keys` is a list so a
key can be replaced: add the new public key, publish (signed with the old
one), then sign with the new one. `RELEASE_KEY=/path/key.json` points the deploy
at a key kept elsewhere.

**Publishing a loader mirror.** `bun run deploy:svg -- prod` builds and packs,
then pushes two commits: the build, and `m.json` naming that commit
(`scripts/loader-sign.ts` signs it there, so the key never leaves this
machine). The outgoing tip is first pushed to `main-prev`, so the build
visitors are halfway through loading stays fetchable; only one previous build
is kept, so leave a few hours between publishes when you can. It then POSTs the
signed `m.json` to every API host's release route and purges `m.json`,
`index.svg`, `index.html` and `q4n.js` on jsDelivr. The script refuses to push
an unpacked build to a loader profile's repo, or a loader build anywhere else.

jsDelivr cannot be made to follow a branch: each of its servers keeps its own
idea of where `@main` is for up to 12 hours, purge or not. Nothing current is
asked of a jsDelivr branch (files are fetched by commit, the manifest from our
API first), except the official link's own page and worker, which reach a new
visitor when jsDelivr next looks. The build that worker runs is current anyway.

**The release route.** The server keeps the newest signed manifest of each
loader repo in `backends.json`:

- `GET /api/release/<owner>/<repo>/m.json` answers any origin (what it hands
  out is signed), `cache-control: no-store`, 120 a minute per client.
- `POST` the same path with a signed `m.json` as the body: taken only when one
  of the repo's keys signed it and its sequence is newer, so it needs no
  secret. 10 a minute per client.
- It also polls GitHub's API for each repo's `m.json`, every 5 minutes, or every
  30 seconds with `GITHUB_TOKEN` set, for a publish whose POST failed.
- What it took is kept in `$BREEZE_DATA_DIR/release-<owner>__<repo>.json`.

Changing `worker` strands every copy made before. A copy on an origin not in
`cors.json` loads and proxies but cannot sign in. A one-file copy whose every
home is blocked has no way in.

**Rehearsing it.** `scripts/loader-sim.ts` stands in for all of it locally: a
copy host, a mirror shaped like jsDelivr, a plain-HTTP source shaped like
githack and a wisp server, each of which can be taken down, made to hang or
crawl, or have its files or manifest altered (its header lists the controls).

```sh
bun run build:svg -- --profile prod
bun scripts/loader-sim.ts publish            # packs svg/b for the sim, signed with a throwaway key
bun run preview:loader                       # then open http://localhost:4710/index.svg
bun scripts/loader-sim.ts publish --ref r2   # publish a second build while it runs
```

## S3 build

Every push to `main` that touches the app runs
[`.github/workflows/publish-s3.yml`](.github/workflows/publish-s3.yml), which
publishes the `s3` profile of `backends.json` to each bucket in its `buckets`:

```
https://penpad.s3.amazonaws.com/index.html
https://s3.amazonaws.com/oakdesk/index.html
```

To keep S3 egress down, the app bundle, the game covers and the bundled
extension zip also go to the public repos in `mirrors`, as a fresh orphan commit
with a new tag per build, and load through jsDelivr
(`cdn.jsdelivr.net`, `fastly.jsdelivr.net`, `gcore.jsdelivr.net`):

- `scripts/cdn-offload.mjs` pins `assets/app/` to the first mirror and spreads
  `assets/img/` and the extension zips over all of them by path hash, so each
  repo stays under jsDelivr's 50 MB limit. The build fails when one would not;
  add another repo to `mirrors` then.
- The bucket's `index.html` asks every mirror for this build's probe file in
  parallel (1.8 s timeout). Each mirror that answers serves its share, and
  anything else comes from the bucket. The app's stylesheet and script carry
  SRI hashes, so a tampered mirror falls back to the bucket too, and a failed
  script keeps that tab on the bucket for the session. `asset()` follows the
  same map.
- The proxy runtime, service workers, `blox/`, `assets/vendor`, icons and every
  JSON file stay on the bucket only: they must be same-origin, or (like
  `bundled.json`, which holds the extension checksums) must not come from a
  public repo.
- `scripts/publish-s3.py` uploads assets before the pages, gzips text, skips
  unchanged files and only deletes files that none of the last three releases
  (or any release under 48 hours old) uses. Mirrors keep their newest 12 tags.

Repo secrets: `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (the
`breeze-publisher` IAM user, scoped to the buckets) and `CDN_DEPLOY_KEYS`, a
JSON object of `"owner/repo": "<private deploy key>"` with write access to each
mirror. Without `CDN_DEPLOY_KEYS` the buckets serve everything. A manual run
can target other buckets with the `buckets` input.

Locally: `CDN_VERSION=<tag> bun run build:s3` and `bun run publish:s3` (needs
`boto3` and AWS credentials). A new bucket needs public read
(`s3:GetObject` on `arn:aws:s3:::BUCKET/*`, Block Public Access off for
policies), the IAM user's policy extended to it, and its origin allowed by
`cors.json` on every backend (`*.s3.amazonaws.com` and
`*.s3.us-east-1.amazonaws.com` already are).

## Announcements

`assets/json/announcements.json` drives the top banner and the What's new window
(the bell in the island). Edit it and deploy; no code changes.

```json
{
  "banner": { "id": "unique-id", "text": "Shown across the top", "href": "https://…", "linkText": "optional link" },
  "entries": [
    { "id": "2026-10-09-thing", "version": "1.1.0", "date": "2026-10-09", "title": "One-line summary", "items": ["one line each"] }
  ]
}
```

Entries go newest first. Each one is headed by its `version` (`title` is the
summary under it; an entry with only a title uses that as the heading), and
clicking the heading collapses it. Only the newest entry starts open. A new banner `id` shows the banner again for everyone
who dismissed the old one; a new entry lights the bell and opens the window once
for returning visitors. First-time visitors start at the newest entry, so they
are not greeted with a list of changes they never saw. `banner` is `null` right now, which hides it.
Links must be `https`.
