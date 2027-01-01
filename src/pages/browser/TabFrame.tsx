import { useEffect, useRef } from "react";
import { ensureEngine } from "./engine";
import { frameOf, getTab, setError, stopLoading, unregisterFrame } from "./store";

// One proxied tab's page. The iframe is created imperatively (React never
// owns it) and rebuilt on every navigation: a fresh iframe per navigation
// keeps scramjet's history attached to the frame it was created for.
export function TabFrame({ tabId, nav }: { tabId: string; nav: number }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let iframe: HTMLIFrameElement | null = null;

    ensureEngine({ modern: getTab(tabId)?.modern })
      .then((engine) => {
        const tab = getTab(tabId);
        if (cancelled || !host.current || !tab || tab.isInternal) return;
        setError(null);
        iframe = document.createElement("iframe");
        iframe.className = "browser-iframe";
        iframe.allowFullscreen = true;
        host.current.replaceChildren(iframe);

        const frame = engine.createFrame(iframe, tabId);
        iframe.addEventListener("load", () => stopLoading(tabId));
        frame.go(tab.url);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        stopLoading(tabId);
        const message = error instanceof Error ? error.message : String(error);
        setError({ tabId, message: `could not start the proxy: ${message}` });
      });

    return () => {
      cancelled = true;
      const entry = frameOf(tabId);
      if (entry && entry.iframe === iframe) unregisterFrame(tabId, entry);
      iframe?.remove();
    };
  }, [tabId, nav]);

  return <div ref={host} className="browser-frame-host" />;
}
