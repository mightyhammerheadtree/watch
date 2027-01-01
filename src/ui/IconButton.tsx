import type { ComponentPropsWithRef } from "react";
import { Icon, type IconName } from "./Icon";
import "./ui.css";

export type IconButtonProps = Omit<ComponentPropsWithRef<"button">, "aria-label" | "title" | "children"> & {
  icon: IconName;
  /** Becomes both the accessible name and the tooltip. */
  label: string;
  size?: "md" | "sm";
  iconSize?: number;
};

export function IconButton({ icon, label, size = "md", iconSize = 18, className, type = "button", ...rest }: IconButtonProps) {
  const cls = ["btn", "btn-plain", "icon-btn", "sl", "squish", size === "sm" ? "is-sm" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={iconSize} />
    </button>
  );
}
