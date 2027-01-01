import { useRef, useState, type FormEvent } from "react";
import { getFullscreenTarget, toggleFullscreen } from "../../lib/browser-url";
import { labelFor, readState } from "../../lib/extensions";
import { MiniPlayer } from "../music/MiniPlayer";
import { canBookmark, toggleBookmark, useBookmarks } from "./bookmarks";
import { appStorage } from "../../lib/storage";
import { Icon } from "../../ui/Icon";
import { IconButton } from "../../ui/IconButton";
import { TextField } from "../../ui/TextField";
import {
  closeExtensionPopup,
  installedExtensions,
  openExtensionPopup,
  useExtensions,
} from "./engine";
import { back, browserStore, closeBrowser, forward, frameOf, go, reload, setCollapsed, useBrowser } from "./store";

// The legacy toolbar: tab-bar toggle and history on the left, the address
// pill in the centre, extensions, fullscreen and close on the right.
export function Toolbar() {
  const tab = useBrowser((s) => s.tabs.find((t) => t.id === s.activeId) ?? null);
  const loading = useBrowser((s) => (s.activeId ? Boolean(s.loading[s.activeId]) : false));
  const collapsed = useBrowser((s) => s.collapsed);
  const input = useRef<HTMLInputElement>(null);
  // What is being typed. While the field has focus a url change from the page
  // never overwrites it; otherwise it shows the tab's url.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = tab && !tab.isInternal ? tab.url : "";

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!tab) return;
    go(tab.id, draft ?? shown);
    input.current?.blur();
  };

  const fullscreen = () => {
    const target = getFullscreenTarget({ frame: frameOf(browserStore.get().activeId)?.frame });
    void toggleFullscreen(document, target).catch(() => {});
  };

  return (
    <div className="browser-toolbar">
      <div className="browser-nav">
        <IconButton
          icon="panel-left"
          label="Toggle tab bar"
          size="sm"
          iconSize={16}
          className="browser-btn browser-collapse"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        />
        <IconButton icon="arrow-left" label="Back" size="sm" iconSize={16} className="browser-btn" onClick={back} />
        <IconButton icon="arrow-right" label="Forward" size="sm" iconSize={16} className="browser-btn" onClick={forward} />
        <IconButton icon="rotate-cw" label="Reload" size="sm" iconSize={16} className="browser-btn" onClick={reload} />
      </div>

      <form className="browser-omnibox" onSubmit={onSubmit}>
        <TextField
          ref={input}
          icon="search"
          aria-label="Address"
          placeholder="search or enter a url"
          autoComplete="off"
          spellCheck={false}
          value={draft ?? shown}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => {
            setDraft(event.target.value);
            event.target.select();
          }}
          onBlur={() => setDraft(null)}
          end={
            <>
              {loading && <span className="browser-spinner" aria-hidden="true" />}
              {tab && <BookmarkButton url={tab.url} title={tab.title} />}
            </>
          }
        />
      </form>

      <div className="browser-actions">
        <MiniPlayer className="browser-mini" />
        <ExtensionButtons />
        <IconButton icon="maximize" label="Fullscreen" size="sm" iconSize={16} className="browser-btn" onClick={fullscreen} />
        {/* Close ends the session (every tab goes, so nothing keeps running or playing), unless Hold my Tabs keeps them. */}
        <IconButton
          icon="x"
          label="Close browser"
          size="sm"
          iconSize={16}
          className="browser-btn"
          onClick={closeBrowser}
        />
      </div>
    </div>
  );
}

// The address bar's bookmark toggle, filled in the accent when the page is saved.
function BookmarkButton({ url, title }: { url: string; title: string }) {
  const saved = useBookmarks().some((b) => b.url === url);
  if (!canBookmark(url)) return null;
  const label = saved ? "Remove bookmark" : "Bookmark this page";
  return (
    <button
      type="button"
      className={`browser-star sl${saved ? " is-saved" : ""}`}
      aria-pressed={saved}
      aria-label={label}
      title={label}
      // Keeps the address field from losing focus (and its draft) on press.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => toggleBookmark(url, title)}
    >
      <Icon name="bookmark" size={15} />
    </button>
  );
}

function ExtensionButtons() {
  const activeId = useBrowser((s) => s.activeId);
  const sapphire = useExtensions((s) => s.sapphire);
  // Sapphire reports badge and icon changes through onChange, which bumps this.
  useExtensions((s) => s.version);
  const popupFor = useExtensions((s) => s.popupFor);
  const installed = installedExtensions(sapphire, activeId);
  const state = readState(appStorage());

  return (
    <div className="browser-extensions" data-extension-buttons="">
      {installed.map((ext) => {
        const label = labelFor(ext, state);
        const open = popupFor === ext.id;
        return (
          <button
            key={ext.id}
            type="button"
            className={`btn btn-plain icon-btn is-sm sl squish browser-btn browser-ext${open ? " is-open" : ""}`}
            title={label}
            aria-label={label}
            aria-expanded={open}
            onClick={() => (open ? closeExtensionPopup() : openExtensionPopup(ext))}
          >
            {ext.iconUrl ? <img src={ext.iconUrl} alt="" /> : label.charAt(0).toUpperCase()}
            {ext.badgeText ? (
              <span
                className="browser-ext-badge"
                style={{
                  ...(ext.badgeColor ? { background: ext.badgeColor } : {}),
                  ...(ext.badgeTextColor ? { color: ext.badgeTextColor } : {}),
                }}
              >
                {ext.badgeText}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
