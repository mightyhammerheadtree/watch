// The movie player's chrome, ported from the controls showPlayer built in
// assets/js/b.movies.js: the top bar, the seek row, the control row and the
// subtitle / source menus. State lives in MoviePlayer; these only draw it.
import { useEffect, useRef, type CSSProperties } from "react";
import { Icon, type IconName } from "../../ui/Icon";

export function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = h ? String(m).padStart(2, "0") : String(m);
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

type PlayerButtonProps = {
  icon: IconName;
  label: string;
  onClick: () => void;
  className?: string;
  hidden?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  iconSize?: number;
};

function PlayerButton({ icon, label, onClick, className, hidden, pressed, expanded, iconSize = 20 }: PlayerButtonProps) {
  if (hidden) return null;
  return (
    <button
      type="button"
      className={["mp-btn", "sl", "squish", className ?? ""].filter(Boolean).join(" ")}
      data-control={icon}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      onClick={onClick}
    >
      <Icon name={icon} size={iconSize} />
    </button>
  );
}

export function TopBar({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="mp-top">
      <PlayerButton icon="x" label="Close" iconSize={22} onClick={onClose} />
      <span className="mp-title">{title}</span>
    </div>
  );
}

// 0..1000, as the legacy seek bar, so a long film still seeks finely.
export const SEEK_MAX = 1000;

type SeekRowProps = {
  time: number;
  duration: number;
  /** 0..SEEK_MAX */
  value: number;
  onInput: (value: number) => void;
  onCommit: (value: number) => void;
};

export function SeekRow({ time, duration, value, onInput, onCommit }: SeekRowProps) {
  const ref = useRef<HTMLInputElement>(null);
  const handlers = useRef({ onInput, onCommit });
  handlers.current = { onInput, onCommit };

  // The drag shows on the input event; the seek itself waits for the native
  // change event (the drag is released), as the legacy bar did, so a drag
  // does not make the stream fetch every point it passes. Both are native
  // listeners: React's onChange also fires on change, after the commit has
  // re-rendered the bar, and would restart the drag at the stale position,
  // pinning the bar there while the video played on.
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const onInputEvent = () => handlers.current.onInput(Number(input.value));
    const onChangeEvent = () => handlers.current.onCommit(Number(input.value));
    input.addEventListener("input", onInputEvent);
    input.addEventListener("change", onChangeEvent);
    return () => {
      input.removeEventListener("input", onInputEvent);
      input.removeEventListener("change", onChangeEvent);
    };
  }, []);

  return (
    <div className="mp-seek-row">
      <span className="mp-time num">{fmtTime(time)}</span>
      <input
        ref={ref}
        type="range"
        className="mp-seek"
        aria-label="Seek"
        aria-valuetext={`${fmtTime(time)} of ${fmtTime(duration)}`}
        min={0}
        max={SEEK_MAX}
        step={1}
        value={value}
        style={{ "--progress": `${(value / SEEK_MAX) * 100}%` } as CSSProperties}
        // Handled by the native listeners above.
        onChange={() => {}}
      />
      <span className="mp-time num">{fmtTime(duration)}</span>
    </div>
  );
}

type ControlRowProps = {
  playing: boolean;
  onTogglePlay: () => void;
  onSkip: (seconds: number) => void;
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onVolume: (volume: number) => void;
  hasSubtitles: boolean;
  hasSources: boolean;
  menu: Menu;
  onMenu: (menu: Menu) => void;
  onPip: () => void;
  fullscreen: boolean;
  onFullscreen: () => void;
};

export type Menu = "subs" | "src" | null;

export function ControlRow(props: ControlRowProps) {
  const { playing, volume, muted, menu, onMenu } = props;
  const level = muted ? 0 : Math.round(volume * 100);
  const silent = muted || volume === 0;
  return (
    <div className="mp-controls">
      <PlayerButton icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={props.onTogglePlay} />
      <PlayerButton icon="skip-back-10" label="Back 10s" onClick={() => props.onSkip(-10)} />
      <PlayerButton icon="skip-forward-10" label="Forward 10s" onClick={() => props.onSkip(10)} />
      <PlayerButton icon={silent ? "volume-off" : "volume-high"} label={silent ? "Unmute" : "Mute"} onClick={props.onToggleMute} />
      <input
        type="range"
        className="mp-vol-slider"
        aria-label="Volume"
        min={0}
        max={100}
        step={1}
        value={level}
        style={{ "--progress": `${level}%` } as CSSProperties}
        onChange={(event) => props.onVolume(Number(event.target.value) / 100)}
      />
      <div className="mp-spacer" />
      <PlayerButton
        icon="subtitles"
        label="Subtitles"
        hidden={!props.hasSubtitles}
        expanded={menu === "subs"}
        onClick={() => onMenu(menu === "subs" ? null : "subs")}
      />
      <PlayerButton
        icon="clapperboard"
        label="Source"
        hidden={!props.hasSources}
        expanded={menu === "src"}
        onClick={() => onMenu(menu === "src" ? null : "src")}
      />
      <PlayerButton icon="pip" label="Picture in Picture" onClick={props.onPip} />
      <PlayerButton
        icon={props.fullscreen ? "minimize" : "maximize"}
        label={props.fullscreen ? "Exit fullscreen" : "Fullscreen"}
        onClick={props.onFullscreen}
      />
    </div>
  );
}

export type MenuItem = { key: string; label: string; active: boolean; onSelect: () => void };

export function PlayerMenu({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <div className="mp-menu" role="menu" aria-label={title}>
      <div className="mp-menu-title">{title}</div>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitemradio"
          aria-checked={item.active}
          className={["mp-menu-item", "sl", item.active ? "is-active" : ""].filter(Boolean).join(" ")}
          onClick={item.onSelect}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

// ---- Source menu with codenames and quality sub-selection ----------------------

export type SourceGroup = {
  codename: string;
  provider: string;
  streams: { index: number; quality?: string; dead?: boolean }[];
};

export function SourceMenu({
  groups,
  activeIndex,
  expanded,
  onExpand,
  onSelect,
}: {
  groups: SourceGroup[];
  activeIndex: number;
  expanded: string | null;
  onExpand: (codename: string | null) => void;
  onSelect: (streamIndex: number) => void;
}) {
  return (
    <div className="mp-menu" role="menu" aria-label="Source">
      <div className="mp-menu-title">Source</div>
      {groups.map((g) => {
        const isActive = g.streams.some((s) => s.index === activeIndex);
        const isDead = g.streams.every((s) => s.dead);
        const isExpanded = expanded === g.codename;
        const single = g.streams.length === 1;
        return (
          <div key={g.codename} className="mp-source-group">
            <button
              type="button"
              role={single ? "menuitemradio" : "menuitem"}
              aria-checked={single ? isActive : undefined}
              aria-expanded={single ? undefined : isExpanded}
              className={["mp-menu-item", "sl", isActive ? "is-active" : "", isDead ? "is-dead" : ""].filter(Boolean).join(" ")}
              onClick={() => {
                if (single) onSelect(g.streams[0]!.index);
                else onExpand(isExpanded ? null : g.codename);
              }}
            >
              <span className="mp-source-name">{g.codename}</span>
              {!single && <Icon name="chevron-right" size={14} className={isExpanded ? "mp-chevron-open" : "mp-chevron"} />}
            </button>
            {!single && isExpanded && (
              <div className="mp-source-qualities">
                {g.streams.map((s) => {
                  const active = s.index === activeIndex;
                  return (
                    <button
                      key={s.index}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={["mp-menu-item", "mp-quality-item", "sl", active ? "is-active" : "", s.dead ? "is-dead" : ""]
                        .filter(Boolean)
                        .join(" ")}
                      onClick={() => onSelect(s.index)}
                    >
                      {s.quality || "auto"}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- Caption menu with global toggle and nested language selector -------------

// How far one press of the timing buttons moves the captions, in seconds.
export const SYNC_STEP = 0.25;

export const fmtOffset = (offset: number): string =>
  offset === 0 ? "0.00s" : `${offset > 0 ? "+" : "\u2212"}${Math.abs(offset).toFixed(2)}s`;

export function CaptionMenu({
  enabled,
  onToggle,
  items,
  offset,
  onOffset,
}: {
  enabled: boolean;
  onToggle: () => void;
  items: MenuItem[];
  /** The showing track's timing offset in seconds, or null without one. */
  offset: number | null;
  onOffset: (offset: number) => void;
}) {
  const languages = items.filter((i) => i.key !== "off");
  return (
    <div className="mp-menu" role="menu" aria-label="Captions">
      <div className="mp-menu-title">Captions</div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        className={["mp-menu-item", "mp-caption-toggle", "sl", enabled ? "is-active" : ""].filter(Boolean).join(" ")}
        onClick={onToggle}
      >
        <span>{enabled ? "On" : "Off"}</span>
        <span className={["mp-toggle-pill", enabled ? "is-on" : ""].filter(Boolean).join(" ")} aria-hidden="true">
          <span className="mp-toggle-knob" />
        </span>
      </button>
      {enabled && offset !== null && (
        <div className="mp-caption-sync" role="group" aria-label="Caption timing">
          <span className="mp-sync-label">Timing</span>
          <button
            type="button"
            className="mp-sync-btn sl squish"
            aria-label={`Show captions ${SYNC_STEP}s earlier`}
            title="Earlier"
            onClick={() => onOffset(offset - SYNC_STEP)}
          >
            {"\u2212"}
          </button>
          <button
            type="button"
            className="mp-sync-value num"
            aria-label={`Caption timing ${fmtOffset(offset)}, reset`}
            title="Reset timing"
            disabled={offset === 0}
            onClick={() => onOffset(0)}
          >
            {fmtOffset(offset)}
          </button>
          <button
            type="button"
            className="mp-sync-btn sl squish"
            aria-label={`Show captions ${SYNC_STEP}s later`}
            title="Later"
            onClick={() => onOffset(offset + SYNC_STEP)}
          >
            +
          </button>
        </div>
      )}
      {enabled && languages.length > 0 && (
        <div className="mp-caption-languages">
          <div className="mp-menu-divider" />
          {languages.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemradio"
              aria-checked={item.active}
              className={["mp-menu-item", "sl", item.active ? "is-active" : ""].filter(Boolean).join(" ")}
              onClick={item.onSelect}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
