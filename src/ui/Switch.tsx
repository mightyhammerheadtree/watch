import type { ButtonHTMLAttributes } from "react";
import { Icon } from "./Icon";
import "./ui.css";

type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "role" | "aria-checked" | "aria-label"> & {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
};

export function Switch({ checked, onChange, label, className, disabled, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={["switch", className ?? ""].filter(Boolean).join(" ")}
      {...rest}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" aria-hidden="true">
        <Icon name="check" className="switch-check" />
      </span>
    </button>
  );
}
