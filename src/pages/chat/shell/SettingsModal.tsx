// The full-window settings layout server and channel settings share: a rail
// of sections, the open section, and a close button (Escape works too).
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../../ui/Icon";
import { closeDialog } from "../state";

export type SettingsTab = { id: string; label: string; danger?: boolean; onSelect?: () => void } | { heading: string };

export function SettingsModal({ title, tabs, active, onTab, children }: { title: string; tabs: SettingsTab[]; active: string; onTab: (id: string) => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector(".chat-menu, .dialog-scrim")) {
        event.preventDefault();
        closeDialog();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const root = document.getElementById("overlay-root") ?? document.body;
  return createPortal(
    <div className="settings-modal" role="dialog" aria-modal="true" aria-label={title}>
      <nav className="settings-modal-rail" aria-label={`${title} sections`}>
        <div className="settings-modal-rail-inner">
          <h2 className="settings-modal-title">{title}</h2>
          {tabs.map((tab, i) =>
            "heading" in tab ? (
              <span key={`h${i}`} className="settings-modal-heading">
                {tab.heading}
              </span>
            ) : (
              <button
                key={tab.id}
                type="button"
                className={`settings-modal-tab${tab.id === active ? " is-active" : ""}${tab.danger ? " is-danger" : ""}`}
                aria-current={tab.id === active ? "page" : undefined}
                onClick={() => (tab.onSelect ? tab.onSelect() : onTab(tab.id))}
              >
                {tab.label}
              </button>
            ),
          )}
        </div>
      </nav>
      <div className="settings-modal-body">
        <div className="settings-modal-content">{children}</div>
        <button type="button" className="settings-modal-close" aria-label="Close" onClick={closeDialog}>
          <Icon name="x" size={18} />
          <span>esc</span>
        </button>
      </div>
    </div>,
    root,
  );
}

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="settings-modal-section">
      <h3>{title}</h3>
      {description && <p className="settings-modal-desc">{description}</p>}
      {children}
    </section>
  );
}
