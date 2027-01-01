import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { closeSettings, showSettingsSection, type SettingsSection } from "../../app/router";
import { DISCORD_INVITE } from "../../island/discord";
import { useSettings } from "../../stores/settings";
import { setWhatsNew } from "../../stores/ui";
import { Icon, type IconName } from "../../ui/Icon";
import { IconButton } from "../../ui/IconButton";
import { AccountSection } from "./AccountSection";
import { AppearanceSection } from "./AppearanceSection";
import { CloakingSection } from "./CloakingSection";
import { CreditsSection } from "./CreditsSection";
import { GeneralSection } from "./GeneralSection";
import { PanicSection } from "./PanicSection";
import { ProxySection } from "./ProxySection";
import type { Flash } from "./shared";
import "./settings.css";

const SECTIONS: { id: SettingsSection; label: string; icon: IconName }[] = [
  { id: "account", label: "Account", icon: "user" },
  { id: "general", label: "General", icon: "sliders-horizontal" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "cloaking", label: "Cloaking", icon: "venetian-mask" },
  { id: "panic", label: "Panic", icon: "triangle-alert" },
  { id: "proxy", label: "Proxy", icon: "wifi" },
  { id: "credits", label: "Credits", icon: "heart" },
];

const STATUS_TIMEOUT = 2200;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]):not([hidden]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Status = { message: string; error: boolean };

// The legacy settings dialog (legacy.html #settings, assets/css/settings.css):
// a rail of pill tabs beside a scrolling list of setting rows. It is opened by
// the #/settings/:section route and drawn over the page you were on.
export function SettingsDialog({ section, closing = false }: { section: SettingsSection; closing?: boolean }) {
  const settings = useSettings();
  // Leaving (App keeps it up for the exit): keys and presses are no longer its.
  const leaving = useRef(closing);
  leaving.current = closing;
  const panel = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>({ message: "", error: false });
  const timer = useRef<number | undefined>(undefined);

  const flash = useCallback<Flash>((message, isError = false) => {
    window.clearTimeout(timer.current);
    setStatus({ message, error: isError });
    timer.current = window.setTimeout(() => setStatus((current) => ({ ...current, message: "" })), STATUS_TIMEOUT);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // The page behind is out of reach while settings is up. Focus starts on the
  // current tab and goes back to whatever opened settings.
  useEffect(() => {
    const page = document.getElementById("root");
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A game or movie player may already hold the page inert; leave it so.
    const wasInert = page?.hasAttribute("inert") ?? true;
    page?.setAttribute("inert", "");
    const box = panel.current;
    box?.querySelector<HTMLElement>(".settings-tab.is-active")?.focus();
    return () => {
      if (!wasInert) page?.removeAttribute("inert");
      // Hand focus back, unless something else has taken it on the way out
      // (on a phone, What's new opens from here as settings closes).
      const now = document.activeElement;
      const takenElsewhere = now instanceof HTMLElement && now !== document.body && !box?.contains(now);
      if (opener?.isConnected && !takenElsewhere) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [section]);

  // Escape and the Tab trap listen on the document, as the legacy dialog
  // did, so they still work after a text field commits on Enter and blurs
  // (focus is then on <body>, outside the panel). An open dropdown stops its
  // own Escape (preventDefault + stopPropagation) and the panic key recorder
  // swallows keys in the capture phase on window, so both get Escape first.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || leaving.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeSettings();
        return;
      }
      const box = panel.current;
      if (event.key !== "Tab" || !box) return;
      const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!box.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === box)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const current = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0]!;
  const props = { settings, flash };
  const root = document.getElementById("overlay-root") ?? document.body;

  return createPortal(
    <div
      className={`settings${closing ? " is-closing" : ""}`}
      inert={closing}
      onPointerDown={(event) => {
        // Only a press that starts on the scrim closes, so a text selection
        // released outside the panel does not.
        if (event.target === event.currentTarget) closeSettings();
      }}
    >
      <div ref={panel} className="settings-panel" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1}>
        <aside className="settings-rail">
          <nav className="settings-tabs" aria-label="Settings sections">
            {SECTIONS.map((entry) => {
              const active = entry.id === section;
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={`settings-tab sl${active ? " is-active" : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => showSettingsSection(entry.id)}
                >
                  <Icon name={entry.icon} />
                  <span>{entry.label}</span>
                </button>
              );
            })}
          </nav>
          {/* On a phone the island drops discord and what's new; they live here instead. */}
          <div className="settings-extras">
            <a className="settings-extra sl squish is-discord" href={DISCORD_INVITE} target="_blank" rel="noopener" aria-label="Join our Discord" title="Join our Discord">
              <Icon name="discord" />
            </a>
            <button
              type="button"
              className="settings-extra sl squish"
              aria-label="What’s new"
              title="What’s new"
              onClick={() => {
                setWhatsNew(true);
                closeSettings();
              }}
            >
              <Icon name="bell" />
            </button>
          </div>
        </aside>

        <div className="settings-body">
          <header className="settings-head">
            <h2 className="settings-head-title">{current.label}</h2>
            <p className={`settings-status${status.error ? " is-error" : ""}`} aria-live="polite">
              {status.message}
            </p>
            <IconButton icon="x" label="Close" size="sm" iconSize={16} className="settings-close" onClick={closeSettings} />
          </header>

          <div ref={scroll} className="settings-scroll">
            <section key={section} className="settings-section" aria-label={current.label}>
              {section === "account" && <AccountSection {...props} />}
              {section === "general" && <GeneralSection {...props} />}
              {section === "appearance" && <AppearanceSection {...props} />}
              {section === "cloaking" && <CloakingSection {...props} />}
              {section === "panic" && <PanicSection {...props} />}
              {section === "proxy" && <ProxySection {...props} />}
              {section === "credits" && <CreditsSection />}
            </section>
          </div>
        </div>
      </div>
    </div>,
    root,
  );
}
