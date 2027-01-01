#!/usr/bin/env bash
# Build the svg/ output for a backends.json profile and publish it to the
# mirror repo jsDelivr reads from, as a single orphan commit (history is
# dropped on purpose: the tree is ~65MB, so it would pile up every deploy).
#
# The mirror comes from the profile's "cdn" url in backends.json:
#   "cdn": "https://cdn.jsdelivr.net/gh/<user>/<repo>@<branch>/"
# Override with SVG_REPO / SVG_BRANCH.
#
# A profile with a "loader" block is published as a loader mirror (README,
# "Publishing"): build-svg.mjs left the build under b/ and an unsigned
# manifest beside it, and this signs it with the release key
# (.release-key.json, or RELEASE_KEY) once the build's commit exists.
#
#   bun run deploy:svg                 # default profile
#   bun run deploy:svg -- prod         # named profile
#   bun run deploy:svg -- prod --no-build   # publish the existing svg/
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="$ROOT/svg"
PROFILE=""
BUILD=1
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    -*) echo "unknown flag: $arg" >&2; exit 1 ;;
    *) PROFILE="$arg" ;;
  esac
done

# Profile -> "<name> <repo url> <branch> <slug> <loader worker or ->", read from backends.json.
TARGET="$(node -e '
const fs = require("fs");
const file = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const name = process.argv[2] || file.default;
const profile = file.backends && file.backends[name];
if (!profile) { console.error(`no profile "${name}"`); process.exit(1); }
const m = /^https:\/\/cdn\.jsdelivr\.net\/gh\/([^/@]+)\/([^/@]+)@([^/]+)\/?$/.exec(profile.cdn || "");
if (!m && !process.env.SVG_REPO) { console.error(`profile "${name}" has no jsdelivr "cdn" url; set one or pass SVG_REPO`); process.exit(1); }
const worker = (profile.loader && profile.loader.worker) || "-";
console.log([name, m ? `https://github.com/${m[1]}/${m[2]}.git` : "-", m ? m[3] : "-", m ? `${m[1]}/${m[2]}` : "-", worker].join(" "));
' "$ROOT/backends.json" "$PROFILE")"
read -r PROFILE CDN_REPO CDN_BRANCH CDN_SLUG WORKER <<<"$TARGET"
[ "$CDN_REPO" = "-" ] && CDN_REPO=""; [ "$CDN_BRANCH" = "-" ] && CDN_BRANCH=""; [ "$CDN_SLUG" = "-" ] && CDN_SLUG=""; [ "$WORKER" = "-" ] && WORKER=""

REPO="${SVG_REPO:-$CDN_REPO}"
BRANCH="${SVG_BRANCH:-${CDN_BRANCH:-main}}"
case "$REPO$BRANCH" in *REPLACE-ME*) echo "backends.json \"cdn\" for $PROFILE is still a placeholder" >&2; exit 1 ;; esac

# Pushing an orphan commit over the source repo's own branch would wipe the app.
norm() { printf '%s' "$1" | sed -E 's#(\.git)?/?$##; s#^git@github.com:#https://github.com/#' | tr 'A-Z' 'a-z'; }
ORIGIN="$(git -C "$ROOT" remote get-url origin 2>/dev/null || true)"
if [ -n "$ORIGIN" ] && [ "$(norm "$REPO")" = "$(norm "$ORIGIN")" ]; then
  echo "REFUSING: $REPO is this repo's own origin; the mirror must be a separate repo" >&2
  exit 1
fi

KEY="${RELEASE_KEY:-$ROOT/.release-key.json}"
# Checked before the build: without the key every copy would refuse it.
if [ -n "$WORKER" ] && [ ! -f "$KEY" ]; then
  echo "no release key at $KEY: every copy would refuse this build (bun scripts/loader-key.ts makes one; restore yours from its backup)" >&2
  exit 1
fi

if [ "$BUILD" = 1 ]; then
  (cd "$ROOT" && node scripts/build-svg.mjs --profile "$PROFILE")
fi
[ -f "$SRC/index.svg" ] || { echo "no build at $SRC; run bun run build:svg first" >&2; exit 1; }

# A loader mirror's root is the loader; a plain build pushed there would
# replace the worker every copy runs, and the other way round would hand a
# plain mirror's visitors a loader that profile never asked for.
LOADER=""
[ -f "$SRC/m.draft.json" ] && LOADER=1
if [ -n "$WORKER" ] && { [ -z "$LOADER" ] || [ ! -f "$SRC/$WORKER" ]; }; then
  echo "REFUSING: profile $PROFILE is a loader mirror but $SRC is not a packed loader build (rebuild without --no-build)" >&2
  exit 1
fi
if [ -z "$WORKER" ] && [ -n "$LOADER" ]; then
  echo "REFUSING: $SRC is a loader build but profile $PROFILE has no loader block" >&2
  exit 1
fi

# The mirror is public: never ship source maps or private files.
if find "$SRC" -name '*.map' | grep -q .; then echo "REFUSING: source maps in $SRC/" >&2; exit 1; fi
if find "$SRC" \( -name '*.sqlite*' -o -name '.env*' -o -name '.release-key*' \) | grep -q .; then echo "REFUSING: private files in $SRC/" >&2; exit 1; fi

STAGE="$(mktemp -d)"; PREV="$(mktemp -d)"
trap 'rm -rf "$STAGE" "$PREV"' EXIT
cp -a "$SRC/." "$STAGE/"

push_retrying() {
  for try in 1 2 3; do
    git push -q --force "$REPO" "$1" && return 0
    [ "$try" = 3 ] || { echo "push of $1 failed, retrying ($try/3)"; sleep 5; }
  done
  return 1
}

# Hand-written files in the mirror survive the history reset.
if git clone -q --depth 1 --branch "$BRANCH" "$REPO" "$PREV" 2>/dev/null; then
  # A copy fetches a build's files at the commit its manifest names. The push
  # below replaces history, so without this the build people are on right now
  # would stop being fetchable the moment the new one lands: a visitor halfway
  # through loading it, or opening a picture later, would get nothing. A
  # second branch on the outgoing tip keeps exactly one previous build alive.
  if [ -n "$LOADER" ]; then
    git -C "$PREV" push -q --force "$REPO" "HEAD:refs/heads/$BRANCH-prev" \
      || echo "note: could not keep the previous build reachable (branch $BRANCH-prev)"
  fi
  for glob in LICENSE 'LICENSE.*' README 'README.*' .gitattributes CNAME; do
    for f in "$PREV"/$glob; do
      [ -e "$f" ] || continue
      cp -a "$f" "$STAGE/"; echo "carried forward: $(basename "$f")"
    done
  done
else
  echo "note: could not read $REPO@$BRANCH (new or empty repo?); nothing to carry forward"
fi
touch "$STAGE/.nojekyll"

cd "$STAGE"
# The draft is not published; it comes back below, once there is a commit to
# name. Parked in a directory the exit trap already removes.
DRAFT="$PREV/.m.draft.json"
[ -z "$LOADER" ] || mv "$STAGE/m.draft.json" "$DRAFT"
SIZE="$(du -sh "$STAGE" | cut -f1)"
AUTHOR=(-c user.name="${GIT_AUTHOR_NAME:-$(git -C "$ROOT" config user.name)}" -c user.email="${GIT_AUTHOR_EMAIL:-$(git -C "$ROOT" config user.email)}")
git init -q -b "$BRANCH"
git add -A
git "${AUTHOR[@]}" commit -q -m "build $(date -u +%Y-%m-%dT%H:%M:%SZ)"

# The manifest names the commit its files are at, so it can only be written
# after that commit exists: a second commit on top, with nothing else in it.
if [ -n "$LOADER" ]; then
  mv "$DRAFT" "$STAGE/m.draft.json"
  bun "$ROOT/scripts/loader-sign.ts" --out "$STAGE" --ref "$(git rev-parse HEAD)" --key "$KEY"
  git add m.json
  git "${AUTHOR[@]}" commit -q -m "manifest"
fi

echo "pushing $SIZE to $REPO ($BRANCH), replacing history"
push_retrying "$BRANCH"

# Our API serves the manifest to copies ahead of every mirror (server/release.ts).
# Handed to every API host the manifest lists, copies hear of this build in
# seconds; a host that refuses picks it up when it next polls GitHub.
if [ -n "$LOADER" ]; then
  told=0
  for head in $(bun -e 'const o = JSON.parse(await Bun.file(process.argv[1]).text()); for (const h of JSON.parse(o.m).src?.heads?.fresh ?? []) if (h.includes("/api/release/")) console.log(h)' "$STAGE/m.json"); do
    if curl -fsS -m 20 -X POST -H "content-type: text/plain" --data-binary "@$STAGE/m.json" "${head}m.json" >/dev/null 2>&1; then
      echo "handed the manifest to $head"
      told=$((told + 1))
    else
      echo "note: $head did not take the manifest; it picks it up from GitHub within minutes"
    fi
  done
  [ "$told" -gt 0 ] || echo "note: no API host took the manifest; copies hear of this build when the servers next poll GitHub"
fi

# jsDelivr caches a branch URL for up to 12 hours; index.svg is what links point at.
# A purge does not make it follow the branch (README, "Publishing"), but it
# costs nothing and sometimes helps.
SLUG="${CDN_SLUG:-$(printf '%s' "$REPO" | sed -E 's#(\.git)?/?$##; s#^.*[:/]([^/]+/[^/]+)$#\1#')}"
if [ -n "$LOADER" ]; then
  # The manifest is what tells every copy there is a new build, and the
  # worker is what the official link itself runs.
  PURGE="m.json index.svg index.html $WORKER"
else
  PURGE="index.svg index.html sw.js blox/index.svg blox/index.html blox/sw.js blox/host.js blox/host.css blox/epoxy.mjs"
fi
for f in $PURGE; do
  curl -fsS -m 20 "https://purge.jsdelivr.net/gh/$SLUG@$BRANCH/$f" >/dev/null \
    || echo "note: could not purge jsDelivr's cached $f (it expires by itself)"
done
echo "done: https://cdn.jsdelivr.net/gh/$SLUG@$BRANCH/index.svg"
