import { useRef, type KeyboardEvent } from "react";
import { Icon } from "./Icon";
import "./ui.css";

type Option<T extends string> = { value: T; label: string };

type SegmentedProps<T extends string> = {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
  size?: "md" | "sm";
  /** Which arrow keys move the selection. A group inside a vertical list leaves up and down to the list. */
  arrows?: "all" | "horizontal";
  /** Extra attributes for the option that holds the group's tab stop. */
  tabStopProps?: Record<`data-${string}`, string>;
};

export function Segmented<T extends string>({ value, options, onChange, label, className, size = "md", arrows = "all", tabStopProps }: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const found = options.findIndex((o) => o.value === value);
  // Roving tabindex: one stop in the group. Fall back to the first option when
  // the value matches none, so the group is never unreachable.
  const active = found >= 0 ? found : 0;

  function move(to: number) {
    const target = options[(to + options.length) % options.length];
    if (!target) return;
    onChange(target.value);
    refs.current[(to + options.length) % options.length]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const from = found >= 0 ? found : 0;
    const vertical = arrows === "all";
    if (event.key === "ArrowRight" || (vertical && event.key === "ArrowDown")) move(from + 1);
    else if (event.key === "ArrowLeft" || (vertical && event.key === "ArrowUp")) move(from - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(options.length - 1);
    else return;
    event.preventDefault();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={["seg", size === "sm" ? "is-sm" : "", className ?? ""].filter(Boolean).join(" ")}
      style={{ "--seg-count": options.length, "--seg-index": Math.max(found, 0) } as React.CSSProperties}
      onKeyDown={onKeyDown}
    >
      {found >= 0 && <span className="seg-thumb" aria-hidden="true" />}
      {options.map((option, index) => (
        <button
          key={option.value}
          ref={(el) => { refs.current[index] = el; }}
          type="button"
          role="radio"
          aria-checked={index === found}
          tabIndex={index === active ? 0 : -1}
          {...(index === active ? tabStopProps : undefined)}
          className="seg-option sl"
          onClick={() => onChange(option.value)}
        >
          {/* The check is drawn for every option so it can spring in and out. */}
          <span className="seg-label">
            <Icon name="check" className="seg-check" />
            {option.label}
          </span>
        </button>
      ))}
    </div>
  );
}
