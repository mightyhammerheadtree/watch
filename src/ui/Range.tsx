import { useState, type ComponentPropsWithRef } from "react";
import "./ui.css";

export type RangeProps = Omit<ComponentPropsWithRef<"input">, "type" | "size">;

export function Range({ className, onChange, value, defaultValue, min = 0, max = 100, ...rest }: RangeProps) {
  // Work uncontrolled too: the fill needs the current value either way.
  const [inner, setInner] = useState(Number(defaultValue ?? min));
  const current = Number(value ?? inner);
  const lo = Number(min);
  const hi = Number(max);
  const fraction = hi > lo ? Math.min(1, Math.max(0, (current - lo) / (hi - lo))) : 0;
  return (
    <span className={["range", className ?? ""].filter(Boolean).join(" ")} style={{ "--range-fraction": fraction } as React.CSSProperties}>
      <span className="range-track" aria-hidden="true"><span className="range-fill" /></span>
      <input
        type="range"
        className="range-input"
        min={min}
        max={max}
        value={value}
        defaultValue={value === undefined ? defaultValue : undefined}
        onChange={(event) => {
          setInner(Number(event.target.value));
          onChange?.(event);
        }}
        {...rest}
      />
    </span>
  );
}
