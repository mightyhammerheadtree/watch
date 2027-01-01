import { useEffect, useRef } from "react";
import { closeExtensionPopup, extensionsStore, useExtensions } from "./engine";
import { browserStore } from "./store";

// Chrome sizes an extension popup to its content, within these bounds.
const POPUP_MIN = { w: 200, h: 60 };
const POPUP_MAX = { w: 800, h: 600 };

// The most the popup may grow to: Chrome's cap, or what the window leaves.
function popupRoom() {
  return {
    w: Math.max(POPUP_MIN.w, Math.min(POPUP_MAX.w, window.innerWidth - 16)),
    h: Math.max(POPUP_MIN.h, Math.min(POPUP_MAX.h, window.innerHeight - 72)),
  };
}

function popupWantedHeight(doc: Document, room: { h: number }) {
  const content = Math.ceil(doc.documentElement.getBoundingClientRect().height);
  return Math.max(POPUP_MIN.h, Math.min(room.h, content));
}

// Sizes the popup to its page, the way Chrome does. The page is measured at
// the narrowest width so fluid content reports its natural width, then the
// height is read at the final width. Cross-origin pages cannot be measured
// and keep the default size.
export function fitPopup(popup: HTMLElement, popupFrame: HTMLIFrameElement): void {
  let doc: Document | null;
  try {
    doc = popupFrame.contentDocument;
  } catch {
    return;
  }
  if (!doc || !doc.body) return;

  const room = popupRoom();
  popup.style.width = "1px";
  const width = Math.max(POPUP_MIN.w, Math.min(room.w, Math.ceil(doc.body.scrollWidth)));
  popup.style.width = `${width}px`;
  popup.style.height = `${popupWantedHeight(doc, room)}px`;
  popup.style.visibility = "";
}

function popupHeightDrifted(popup: HTMLElement, popupFrame: HTMLIFrameElement): boolean {
  try {
    const doc = popupFrame.contentDocument;
    if (!doc || !doc.body) return false;
    const wanted = popupWantedHeight(doc, popupRoom());
    return Math.abs(wanted - popup.getBoundingClientRect().height) > 1;
  } catch {
    return false;
  }
}

// The extension's own page in a frame, hung under its button, plus the
// shield that covers the page while it is open.
export function ExtensionPopup() {
  const popupFor = useExtensions((s) => s.popupFor);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const sapphire = extensionsStore.get().sapphire;
    const popup = box.current;
    const popupFrame = frame.current;
    if (!popupFor || !sapphire || !popup || !popupFrame) return;

    let live = true;
    let watch: ReturnType<typeof setInterval> | undefined;
    const stopWatching = () => {
      clearInterval(watch);
      watch = undefined;
    };

    popup.style.visibility = "hidden";
    // If the page never reports a size, show it at its default rather than never.
    const reveal = setTimeout(() => {
      popup.style.visibility = "";
    }, 1000);

    // Every load inside the popup re-fits it, and while it stays open its
    // height is watched so content that grows or shrinks (uBlock reveals
    // sections as you use it) keeps it snug. ResizeObserver does not fire
    // across documents here, so this polls; a read of the height is cheap and
    // only a change re-fits.
    const onLoad = () => {
      stopWatching();
      fitPopup(popup, popupFrame);
      watch = setInterval(() => {
        if (popupHeightDrifted(popup, popupFrame)) fitPopup(popup, popupFrame);
      }, 250);
    };
    popupFrame.addEventListener("load", onLoad);

    const activeId = browserStore.get().activeId;
    void sapphire
      .mountExtensionPopup(popupFrame, popupFor, activeId == null ? null : Number(activeId))
      .then((mounted) => {
        if (!mounted && live) closeExtensionPopup();
      });

    // The popup closes on Escape, on a click on the shield that covers the
    // page (clicks inside a proxied iframe never reach this document), and on
    // any click on the toolbar outside its own button.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (popup.contains(target) || target?.closest?.(".browser-ext")) return;
      closeExtensionPopup();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeExtensionPopup();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      live = false;
      clearTimeout(reveal);
      stopWatching();
      popupFrame.removeEventListener("load", onLoad);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      sapphire.unmountExtensionPopup(popupFrame);
    };
  }, [popupFor]);

  const open = popupFor !== null;
  return (
    <>
      <div className="browser-popup-shield" hidden={!open} onPointerDown={() => closeExtensionPopup()} />
      <div ref={box} className="browser-popup" hidden={!open}>
        <iframe ref={frame} className="browser-popup-frame" title="Extension popup" />
      </div>
    </>
  );
}
