import { useEffect } from "react";
import { Home } from "../home/Home";
import { closeExtensionPopup, ensureEngine } from "./engine";
import { ExtensionPopup } from "./ExtensionPopup";
import { browserStore, getTab, go, newTab, setError, useBrowser, type Tab } from "./store";
import { TabFrame } from "./TabFrame";
import { TabList } from "./TabList";
import { Toolbar } from "./Toolbar";
import "./browser.css";

// The proxy browser. App mounts it the first time #/browser opens and then
// only hides it, so tabs and their iframes survive leaving the page.
export function BrowserPage({ hidden }: { hidden: boolean }) {
  const tabs = useBrowser((s) => s.tabs);
  const activeId = useBrowser((s) => s.activeId);

  useEffect(() => {
    if (hidden) {
      closeExtensionPopup();
      return;
    }
    // Opening the browser with nothing in it opens the new tab page.
    if (browserStore.get().tabs.length === 0) newTab();
    // Starting the proxy as the browser opens means the extension buttons are
    // there, and uBlock is installed, before the first page is requested.
    ensureEngine().catch(() => {});
  }, [hidden]);

  // Glass frosts the frame only over the internal new tab page; over a live
  // iframe the full-window blur costs frames and is hidden by opaque pages.
  const internalActive = tabs.some((t) => t.id === activeId && t.isInternal);

  return (
    <section className="browser" hidden={hidden} aria-label="Browser">
      <Toolbar />
      <div className="browser-body">
        <TabList />
        <div className={`browser-frames${internalActive ? " is-internal" : ""}`}>
          {tabs.map((tab) => (
            <TabPane key={tab.id} tab={tab} active={tab.id === activeId} />
          ))}
        </div>
      </div>
      <ExtensionPopup />
      <ErrorBar />
    </section>
  );
}

// Inactive panes are `hidden`, which also tells Home's "/" shortcut to leave
// a background tab's search alone.
function TabPane({ tab, active }: { tab: Tab; active: boolean }) {
  return (
    <div className="browser-pane" hidden={!active}>
      {tab.isInternal ? (
        // Keyed by nav so a reload renders the page again. A search here
        // navigates this tab, the way a real new tab page behaves.
        <Home key={tab.nav} onNavigate={(input) => go(tab.id, input)} />
      ) : (
        <TabFrame tabId={tab.id} nav={tab.nav} />
      )}
    </div>
  );
}

function ErrorBar() {
  const error = useBrowser((s) => s.error);
  if (!error) return null;

  const retry = () => {
    setError(null);
    const tab = getTab(browserStore.get().activeId);
    if (tab) go(tab.id, tab.url);
  };

  return (
    <div className="browser-error surface-dark" role="alert">
      <p className="browser-error-text">{error.message}</p>
      <button type="button" className="browser-retry sl squish" onClick={retry}>
        retry
      </button>
    </div>
  );
}
