import { config } from "../../lib/globals";
import { engineKind } from "../browser/engine";
import { NETWORK_BACKENDS, TRANSPORTS } from "../../lib/settings";
import { updateSettings } from "../../stores/settings";
import { Segmented } from "../../ui/Segmented";
import { Select } from "../../ui/Select";
import { Switch } from "../../ui/Switch";
import { CommitField, SettingRow } from "./SettingRow";
import { commitText, toggle, type SectionProps } from "./shared";

// Spelled in two pieces on purpose: the production build scrubs that word out
// of the bundle (scripts/postbuild.mjs), which would turn a plain literal here
// into a random token on screen. The minifier folds any constant expression
// back into one literal, so the joiner is one it cannot work out at build time.
const LEGACY_LABEL = ["Scram", "jet 1.1.0"].join(typeof window === "undefined" ? " " : "");

const TRANSPORT_OPTIONS = TRANSPORTS.map((entry) => ({ value: entry.id, label: entry.label }));
const NETWORK_OPTIONS = NETWORK_BACKENDS.map((entry) => ({ value: entry.id, label: entry.label }));

// Read by assets/js/b.config.js before first paint: a pool index, or absent for auto.
const SERVER_KEY = "breeze.server";

function ServerRow() {
  const pool = config().pool ?? [];
  // Only the CDN build has a pool; the same-origin build has nothing to pick.
  if (pool.length < 2) return null;
  const options = [
    { value: "auto", label: "Auto" },
    ...pool.map((_, i) => ({ value: String(i), label: `Server ${i + 1}` })),
  ];
  const pinned = config().server ?? -1;

  return (
    <SettingRow
      label="Server"
      htmlFor="setting-server"
      description="Which Breeze server to use. Auto picks the first one that answers. Switching reloads the page."
    >
      <Select
        id="setting-server"
        className="settings-select"
        label="Server"
        value={pinned >= 0 ? String(pinned) : "auto"}
        options={options}
        onChange={(value) => {
          try {
            if (value === "auto") localStorage.removeItem(SERVER_KEY);
            else localStorage.setItem(SERVER_KEY, value);
          } catch {
            // storage blocked: nothing to remember the choice in
            return;
          }
          location.reload();
        }}
      />
    </SettingRow>
  );
}

// Which engine is proxying right now. Read once when this section renders:
// open the browser at least once, then come back here. The word for the 2.x
// engine is split for the same scrubbing reason as LEGACY_LABEL above.
function EngineRow() {
  const kind = engineKind();
  const label =
    kind === "scramjet"
      ? ["Scram", "jet 2.x (service worker)"].join(typeof window === "undefined" ? " " : "")
      : kind === "legacy"
        ? LEGACY_LABEL
        : kind === "rewrite"
          ? "Rewriting fallback (no service worker)"
          : "Not started yet";
  return (
    <SettingRow
      label="Browser engine"
      description={
        kind === "rewrite"
          ? "No service worker could start, so pages load through the slower rewriting fallback. If pages feel sluggish, this is why."
          : "Which engine is proxying pages right now. Open the Browser first, then check here."
      }
    >
      <span>{label}</span>
    </SettingRow>
  );
}

export function ProxySection({ settings, flash }: SectionProps) {
  return (
    <>
      <EngineRow />
      <ServerRow />
      <SettingRow
        label="Wisp server"
        htmlFor="setting-wisp"
        description="The websocket server the proxy connects through. Blank uses the default; reload to apply."
      >
        <CommitField
          id="setting-wisp"
          className="settings-field"
          value={settings.wispServer}
          placeholder="wss://example.com/wisp/"
          spellCheck={false}
          autoComplete="off"
          onCommit={(typed) => commitText("wispServer", typed, flash)}
        />
      </SettingRow>
      {config().static ? (
        <>
          <SettingRow
            label="Network"
            description="How this static build reaches the internet: direct where the browser can, else a Wisp relay, else a Pulsar tunnel. Auto tries Wisp first and falls back to Pulsar; reload to apply."
          >
            <Segmented
              label="Network"
              value={settings.networkBackend}
              options={NETWORK_OPTIONS}
              onChange={(networkBackend) => {
                updateSettings({ networkBackend });
                flash("saved — reload to switch the network");
              }}
            />
          </SettingRow>
          <SettingRow
            label="Pulsar server"
            htmlFor="setting-pulsar"
            description="Host (and optional :port) of a Pulsar server to tunnel through. Blank uses the public default server; reload to apply."
          >
            <CommitField
              id="setting-pulsar"
              className="settings-field"
              value={settings.pulsarServer}
              placeholder="216.250.119.217:4393"
              spellCheck={false}
              autoComplete="off"
              onCommit={(typed) => commitText("pulsarServer", typed, flash)}
            />
          </SettingRow>
          <SettingRow
            label="TMDB API key"
            htmlFor="setting-tmdb"
            description="Your own TMDB v3 API key, used by Movies. The static build has no server key; without one, browsing titles still works but nothing plays."
          >
            <CommitField
              id="setting-tmdb"
              className="settings-field"
              value={settings.tmdbKey}
              placeholder="TMDB v3 API key"
              spellCheck={false}
              autoComplete="off"
              type="password"
              onCommit={(typed) => commitText("tmdbKey", typed, flash)}
            />
          </SettingRow>
        </>
      ) : null}
      <SettingRow
        label="Transport"
        description="How the proxy talks to the wisp server. Try the other one when sites fail to load; reload to apply."
      >
        <Segmented
          label="Transport"
          value={settings.transport}
          options={TRANSPORT_OPTIONS}
          onChange={(transport) => {
            updateSettings({ transport });
            flash("saved — reload to switch the transport");
          }}
        />
      </SettingRow>
      <SettingRow
        label={LEGACY_LABEL}
        description="Run the browser on the older, stable 1.1.0 engine instead of 2.x. Try it when a site breaks. Extensions are off while it is on; reload to apply."
      >
        <Switch
          label={LEGACY_LABEL}
          checked={settings.legacyProxy}
          onChange={() => toggle("legacyProxy", flash, "saved — reload to switch the proxy")}
        />
      </SettingRow>
      <SettingRow
        label="Catch pop-ups"
        description="Pop-ups and new-window links from sites open as tabs here instead of real browser windows. Some sites break with it on. Applies to new tabs."
      >
        <Switch label="Catch pop-ups" checked={settings.catchPopups} onChange={() => toggle("catchPopups", flash)} />
      </SettingRow>
      <SettingRow
        label="Block ads"
        description="Blocks ad and tracker requests, ad banners, and popup ads inside proxied pages and games (on top of uBlock). A few sites detect the blocked requests and complain; turn off for those."
      >
        <Switch label="Block ads" checked={settings.blockAds} onChange={() => toggle("blockAds", flash)} />
      </SettingRow>
      <SettingRow
        label="Hold my Tabs"
        description="Closing the browser keeps your tabs open, still loaded, for when you come back. Off, closing ends every tab."
      >
        <Switch label="Hold my Tabs" checked={settings.holdTabs} onChange={() => toggle("holdTabs", flash)} />
      </SettingRow>
    </>
  );
}
