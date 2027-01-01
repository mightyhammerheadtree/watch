import type { ComponentPropsWithRef, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import "./ui.css";

export type TextFieldProps = Omit<ComponentPropsWithRef<"input">, "size"> & {
  icon?: IconName;
  size?: "md" | "sm";
  /** Shown inside the pill after the input, e.g. a loading spinner. */
  end?: ReactNode;
};

export function TextField({ icon, size = "md", end, className, type = "text", ...rest }: TextFieldProps) {
  const cls = ["field", size === "sm" ? "is-sm" : "", icon ? "has-icon" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <span className={cls}>
      {icon && <Icon name={icon} size={16} className="field-icon" />}
      <input type={type} className="field-input" {...rest} />
      {end}
    </span>
  );
}
