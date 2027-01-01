#!/bin/bash

# Vendors the Scramjet proxy runtime into the static site.
#
# Scramjet's controller resolves its own assets from fixed absolute paths
# (/scramjet/scramjet.js, /scramjet/scramjet.wasm, /controller/controller.inject.js),
# so the files land at the site root rather than under assets/. sw.js already
# importScripts("/controller/controller.sw.js"), which this keeps satisfied.
#
# Re-run to upgrade, then commit the result.

set -euo pipefail

# Scramjet 2.1.0 is the first stable 2.x release (npm "latest"); controller 0.1.0 pins it.
SCRAMJET_VERSION="2.1.0"
CONTROLLER_VERSION="0.1.0"
EPOXY_VERSION="3.0.2"
LIBCURL_VERSION="2.0.6"
UTILS_VERSION="0.0.3"

ROOT="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fetch_package() {
    local name="$1" version="$2" out="$3"
    local url="https://registry.npmjs.org/@mercuryworkshop/${name}/-/${name}-${version}.tgz"

    echo "[${name}] ${version}"
    if ! curl -s -f -L -o "${TMP}/${name}.tgz" "$url"; then
        echo "  -> failed to download ${url}" >&2
        exit 1
    fi
    mkdir -p "${TMP}/${out}"
    tar xzf "${TMP}/${name}.tgz" -C "${TMP}/${out}"
}

install_file() {
    local src="$1" dest="$2"
    mkdir -p "$(dirname "$dest")"
    cp "$src" "$dest"
    echo "  -> ${dest#"$ROOT"/}"
}

fetch_package "scramjet" "$SCRAMJET_VERSION" "scramjet"
install_file "${TMP}/scramjet/package/dist/scramjet.js" "${ROOT}/scramjet/scramjet.js"
install_file "${TMP}/scramjet/package/dist/scramjet.wasm" "${ROOT}/scramjet/scramjet.wasm"

fetch_package "scramjet-controller" "$CONTROLLER_VERSION" "controller"
for file in controller.api.js controller.sw.js controller.inject.js; do
    install_file "${TMP}/controller/package/dist/${file}" "${ROOT}/controller/${file}"
done

# Wisp transports, picked by the Transport setting under Settings > Proxy. Each
# ships as a single self-contained ES module with its wasm inlined, so it needs
# no bundler and no separate asset.
fetch_package "epoxy-transport" "$EPOXY_VERSION" "epoxy"
install_file "${TMP}/epoxy/package/dist/index.mjs" "${ROOT}/assets/vendor/epoxy-transport.mjs"
fetch_package "libcurl-transport" "$LIBCURL_VERSION" "libcurl"
install_file "${TMP}/libcurl/package/dist/index.mjs" "${ROOT}/assets/vendor/libcurl-transport.mjs"

# Frame plugins: url watching and escaped-link capture. Also a single
# self-contained ES module.
fetch_package "scramjet-utils" "$UTILS_VERSION" "utils"
install_file "${TMP}/utils/package/dist/scramjet-utils.mjs" "${ROOT}/assets/vendor/scramjet-utils.mjs"

# ---- Scramjet 1.1.0 (the "Scramjet 1.1.0" switch under Settings > Proxy) ----
#
# The older stable line, run side by side with 2.x. It talks to wisp through
# bare-mux and the bare-mux-era transports (epoxy-transport 3.x and
# libcurl-transport 2.x speak the 2.x transport API, not bare-mux's), and has
# its own service worker scoped to assets/legacy/, so it never touches the 2.x
# worker at the root. Files are renamed to drop the vendor name; postbuild.mjs
# ships this folder as-is (no scrub, no obfuscation).
# sw.js and boot.mjs in that folder are breeze's own and are left alone here.
LEGACY_SCRAMJET_VERSION="1.1.0"
BARE_MUX_VERSION="2.1.9"
LEGACY_EPOXY_VERSION="2.1.29"
# 1.5.x builds its session in init() before the wasm has loaded and throws
# "wasm not loaded yet" on the first request; 1.4.0 waits for it.
LEGACY_LIBCURL_VERSION="1.4.0"
LEGACY="${ROOT}/assets/legacy"

# Drops the trailing sourceMappingURL comment: the maps are not shipped.
install_stripped() {
    install_file "$1" "$2"
    sed -i -e '${/^\/\/# sourceMappingURL=/d}' "$2"
}

fetch_package "scramjet" "$LEGACY_SCRAMJET_VERSION" "legacy-scramjet"
install_stripped "${TMP}/legacy-scramjet/package/dist/scramjet.all.js" "${LEGACY}/sj.all.js"
install_stripped "${TMP}/legacy-scramjet/package/dist/scramjet.sync.js" "${LEGACY}/sj.sync.js"
install_file "${TMP}/legacy-scramjet/package/dist/scramjet.wasm.wasm" "${LEGACY}/sj.wasm.wasm"

fetch_package "bare-mux" "$BARE_MUX_VERSION" "bare-mux"
install_stripped "${TMP}/bare-mux/package/dist/index.mjs" "${LEGACY}/bm.mjs"
install_stripped "${TMP}/bare-mux/package/dist/worker.js" "${LEGACY}/bm.worker.js"

fetch_package "epoxy-transport" "$LEGACY_EPOXY_VERSION" "legacy-epoxy"
install_stripped "${TMP}/legacy-epoxy/package/dist/index.mjs" "${LEGACY}/epoxy.mjs"

fetch_package "libcurl-transport" "$LEGACY_LIBCURL_VERSION" "legacy-libcurl"
install_stripped "${TMP}/legacy-libcurl/package/dist/index.mjs" "${LEGACY}/libcurl.mjs"

echo "done."
