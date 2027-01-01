# Build and DOM Hardening Design

## Summary

Breeze currently serves its source tree directly. Its application JavaScript,
CSS selectors, Scramjet/controller paths, service-worker filename, and proxy
runtime signatures are stable across deployments. The application UI also
lives in the document light DOM.

This change introduces a conventional production artifact in `dist/` and
makes production builds vary those stable identifiers. It also mounts the
Breeze UI in a closed shadow root in both development and production. The
scope is deliberately limited to protecting Breeze's own deployment surface:
it does not spoof browser identity, alter navigator properties, add canvas
noise, or change WebRTC behavior in proxied pages.

## Goals

- Produce a self-contained `dist/` tree through `npm run build`.
- Keep the source-serving development workflow readable and debuggable.
- Obfuscate Breeze-owned production JavaScript without breaking proxy code.
- Rotate proxy asset paths, selected globals, DOM identifiers, and selected
  classes on every production build.
- Scrub known Scramjet/controller signature strings from shipped JavaScript
  and the Scramjet WASM binary.
- Remove shipped source maps.
- Mount the application UI in a closed shadow root without breaking current
  navigation, settings, browser, games, cloud-player, or fullscreen behavior.
- Make incomplete or internally inconsistent builds fail before replacing the
  last valid `dist/` tree.

## Non-goals

- User-agent or navigator spoofing.
- Canvas fingerprint noise.
- WebRTC interception or IP-address masking beyond Scramjet's existing
  transport behavior.
- Defeating CAPTCHA, abuse prevention, authentication, or other third-party
  security controls.
- Replacing Breeze's framework-free UI with React, Vite, or another frontend
  framework.
- Obfuscating vendor, transport, controller, or cross-realm code.

## Development and Deployment Contract

The package scripts will distinguish development from production:

- `npm run dev` runs the Bun server against the source tree.
- `npm run build` creates and validates `dist/`.
- `npm start` runs the Bun server with `STATIC_DIR=dist` and therefore requires
  a successful build first.
- `npm run check` continues to run the existing test and syntax suite and adds
  build-specific tests.

Production documentation and the PM2 configuration will build before serving
and will point the static server at `dist/`. Runtime data, including SQLite
files, is never copied into the artifact.

## Application Root Architecture

### Markup and bootstrap

`index.html` will retain metadata, external scripts, proxy bootstrap scripts,
and the application entry script in the real document. The Breeze interface
markup will live in an inert template next to a dedicated host element.

An ES-module bootstrap will:

1. Find the host and template.
2. Attach a shadow root with `mode: "closed"`.
3. Move the template contents into that root.
4. Install the application styles in the root.
5. Initialize the UI modules in their existing dependency order.

The shadow-root reference remains private to the module graph. It is never
assigned to `window`, an element property, or another public object. When
`attachShadow` is unavailable or throws, the bootstrap mounts the same markup
into the host's light DOM so the application remains usable.

### Root access

A small `app-root` module will expose operations rather than the root object:

- query one or many UI elements;
- append UI-owned nodes such as dropdown menus;
- register root-scoped event listeners;
- add, remove, and inspect application state classes on the host;
- access the active element within the application tree;
- update a shadow-owned stylesheet reference.

UI modules will use these operations instead of querying or mutating
`document.body`. Code concerned with browser APIs or document metadata will
continue to use the real document. This includes service workers, fullscreen
state, page visibility, title, favicon, and dynamically created launcher
documents.

### Styles and events

Application stylesheet links will be created inside the shadow root. Theme
switching will update the shadow-owned color stylesheet. Font settings remain
inherited through the host, while application-specific style changes target
the host or nodes inside the root.

Rules currently keyed to body state, such as `body.browser-open`, become host
rules such as `:host(.browser-open)`. Global page sizing remains on `html` and
`body`; the host receives the full-viewport layout needed by the application.

Listeners that need the original UI event target, notably dropdown pointer and
scroll handling, attach inside the application root. Truly document-level
events, including visibility changes and fullscreen changes, remain on
`document`. Keyboard behavior will be tested after the move because composed
events may be retargeted at the host outside a shadow tree.

## Production Build Architecture

### Staging and copying

`build/build.mjs` will create a temporary staging directory adjacent to
`dist/`. It copies an explicit allowlist:

- the application HTML;
- deployable assets, excluding unit tests and source maps;
- the Scramjet and controller runtime files needed by Breeze;
- the service worker.

Server source, tests, repository metadata, build inputs, package-manager files,
runtime databases, logs, and other local state are not copied.

The build replaces `dist/` only after every transform and audit succeeds. A
failed build removes its own staging directory and leaves the previous artifact
unchanged.

### Runtime manifest

`build/runtime-manifest.mjs` will generate cryptographically random,
collision-checked values for:

- Scramjet and controller directory names;
- required files inside those directories;
- the service-worker filename;
- the proxy URL prefix;
- selected proxy globals;
- selected application IDs and classes;
- an asset/build salt.

Tests can supply a fixed manifest so transformations have stable expected
outputs. Production builds always generate a fresh manifest; no generated
manifest is committed as a deployable secret.

### Rewriting and scrubbing

The post-copy transform will update references consistently across HTML,
application JavaScript, CSS, and service-worker JavaScript before renaming the
underlying files.

Known proxy global names and fingerprint literals will be replaced in shipped
JavaScript. WASM replacement strings will be padded or truncated to exactly
the original byte length. Any replacement that cannot preserve length causes
the build to fail rather than writing a potentially invalid binary.

Application asset references will receive the build salt where safe. Every
rewritten reference must resolve to a staged file, except URLs intentionally
handled by API routes, the reverse proxy, or an external origin.

### JavaScript obfuscation boundary

`javascript-obfuscator` will process Breeze-owned browser code after reference
rewriting. The options will favor reliable string hiding and identifier
mangling over fragile control-flow transformations.

The following are excluded:

- Scramjet runtime files;
- controller runtime files;
- the service worker and transport runtime;
- third-party vendor modules;
- code whose function source is serialized and evaluated in another realm.

The exclusion list is explicit and covered by a build test. If new code begins
crossing realms, it must be added to the exclusion boundary before shipping.

### Output audit

Before publishing the staged tree, the build verifies that:

- all required inputs produced an output;
- no path escaped the staging directory;
- all generated names are unique;
- no source maps remain;
- stable proxy paths and selected original globals are absent;
- configured proxy fingerprint literals are absent from JavaScript and WASM;
- HTML, CSS, JavaScript, and worker references point to files that exist;
- the rewritten service worker imports the rewritten controller worker;
- the application entry and shadow-root bootstrap are present.

## Server Integration

The existing static-path containment check remains authoritative. When serving
`dist/`, the handler will allow regular files beneath that resolved root rather
than relying on source-era directory names such as `scramjet/` and
`controller/`, which no longer exist after rotation. Hidden files and path
traversal remain rejected.

API routing, WebSocket upgrades, health endpoints, security headers, SPA
fallback behavior, conditional requests, and cache policy retain their current
semantics. The rotated service-worker response still receives
`Service-Worker-Allowed: /` and the same no-cache behavior currently applied to
`sw.js`. The build writes the current worker filename to
`dist/.breeze-build.json`. The server reads that metadata at startup but never
serves the hidden file, and uses the declared name when applying worker-specific
headers and caching. It does not guess the worker from its extension.

The cloud games API continues reading `assets/json/cloudgames.json` relative to
the selected static root, so the catalog copied into `dist/` is the catalog
served by that deployment.

## Failure Handling

- Missing build inputs, transformation errors, unresolved references, unsafe
  output paths, and failed audits terminate the build with a nonzero status.
- The last valid `dist/` remains intact after a failed build.
- Shadow-root creation failure activates the light-DOM fallback and reports a
  sanitized client error.
- Stylesheet load failures are reported through the existing client-error
  endpoint but do not prevent bootstrap from initializing the UI.
- A missing production artifact causes `npm start` to fail clearly instead of
  silently serving source files.
- Obfuscation errors identify the input file but do not print transformed
  source or local environment values.

## Testing and Acceptance Criteria

Automated tests will cover:

- runtime-manifest shape, uniqueness, and fixed-manifest determinism;
- safe staging/output path validation;
- path, global, ID, and class rewriting;
- fixed-length JavaScript and WASM fingerprint replacement;
- source-map and non-deployable-file exclusion;
- dangling-reference and unresolved-signature build failures;
- preservation of the previous artifact after a failed build;
- static serving of rotated paths and the rotated worker header;
- rejection of traversal and hidden files in the production root;
- shadow-root helper behavior and the light-DOM fallback;
- the existing URL, games, settings, server, lifecycle, and guard suites.

Release verification requires:

1. `npm run check` passes.
2. `npm run build` passes twice and the two manifests use different runtime
   identifiers.
3. The built server starts with `STATIC_DIR=dist`.
4. The production artifact contains no source maps, test files, databases, or
   unrotated configured proxy signatures.
5. A browser smoke test confirms home navigation, settings, theme/font changes,
   games pagination, direct iframe playback, browser tabs, cloud-player entry,
   overlay close behavior, and fullscreen of the active iframe.
6. Page scripts cannot obtain the closed `ShadowRoot` through
   `host.shadowRoot` or a Breeze global.

## Rollout

The change ships as one coordinated build/runtime migration because rotated
paths, worker registration, server allowlisting, and the client bootstrap must
agree on a single manifest. The first deployment will run `npm run build`
before restarting the process. Returning clients will receive the revalidated
HTML and rotated worker URL; worker bootstrap logic will unregister obsolete
workers whose script URLs no longer exist.

Rollback consists of deploying the previous commit and rebuilding its artifact.
No database or user-data migration is involved.
