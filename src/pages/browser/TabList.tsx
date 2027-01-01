import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { getFavicon, hostnameOf } from "../../lib/browser-url";
import { Icon } from "../../ui/Icon";
import { removeBookmark, useBookmarks, type Bookmark } from "./bookmarks";
import { activate, browserStore, closeTab, go, newTab, openInBrowser, useBrowser, type Tab } from "./store";

// The vertical tab list: your bookmarks as a grid of favicons, a "new tab"
// pill, then one pill per tab with its favicon, title and close button.
// Collapsed, every row is a centred circle and the grid is one column.
export function TabList() {
  const tabs = useBrowser((s) => s.tabs);
  const activeId = useBrowser((s) => s.activeId);
  const collapsed = useBrowser((s) => s.collapsed);

  return (
    <aside className={`browser-sidebar surface-dark${collapsed ? " is-collapsed" : ""}`}>
      <Bookmarks />
      <button type="button" className="browser-newtab sl squish" title="New tab" onClick={() => newTab()}>
        <Icon name="plus" />
        <span className="browser-newtab-label">new tab</span>
      </button>
      <div className="browser-tabs" role="tablist" aria-label="Tabs" aria-orientation="vertical">
        {tabs.map((tab) => (
          <TabRow key={tab.id} tab={tab} active={tab.id === activeId} />
        ))}
      </div>
    </aside>
  );
}

function Bookmarks() {
  const bookmarks = useBookmarks();
  if (!bookmarks.length) return null;
  return (
    <nav className="browser-bookmarks" aria-label="Bookmarks">
      {bookmarks.map((bookmark) => (
        <BookmarkTile key={bookmark.url} bookmark={bookmark} />
      ))}
    </nav>
  );
}

// Opens in the current tab; a middle or modified click opens a new one.
function BookmarkTile({ bookmark }: { bookmark: Bookmark }) {
  const [failed, setFailed] = useState(false);
  const icon = getFavicon(bookmark.url);
  const open = (event: MouseEvent) => {
    const activeId = browserStore.get().activeId;
    if (event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey || !activeId) openInBrowser(bookmark.url);
    else go(activeId, bookmark.url);
  };
  return (
    <div className="browser-bookmark">
      <button
        type="button"
        className="browser-bookmark-open sl squish"
        title={`${bookmark.title}\n${hostnameOf(bookmark.url)}`}
        aria-label={bookmark.title}
        onClick={open}
        onAuxClick={(event) => event.button === 1 && open(event)}
      >
        {icon && !failed ? (
          <img src={icon} alt="" draggable={false} onError={() => setFailed(true)} />
        ) : (
          <span className="browser-bookmark-letter">{hostnameOf(bookmark.url).charAt(0).toUpperCase()}</span>
        )}
      </button>
      <button
        type="button"
        className="browser-bookmark-remove"
        title="Remove bookmark"
        aria-label={`Remove bookmark ${bookmark.title}`}
        onClick={() => removeBookmark(bookmark.url)}
      >
        <Icon name="x" size={10} />
      </button>
    </div>
  );
}

function TabRow({ tab, active }: { tab: Tab; active: boolean }) {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(tab.id);
    }
  };

  return (
    <div
      className={`browser-tab sl${active ? " is-active" : ""}`}
      role="tab"
      aria-selected={active}
      tabIndex={0}
      title={tab.title}
      onClick={() => activate(tab.id)}
      onKeyDown={onKeyDown}
    >
      <span className="browser-tab-icon">
        {tab.favicon ? <img src={tab.favicon} alt="" /> : <Icon name="house" />}
      </span>
      <span className="browser-tab-label">{tab.title}</span>
      <button
        type="button"
        className="browser-tab-close sl"
        title="Close tab"
        aria-label="Close tab"
        onClick={(event) => {
          event.stopPropagation();
          closeTab(tab.id);
        }}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
