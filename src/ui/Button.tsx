import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import "./ui.css";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "plain";
  size?: "md" | "sm";
  icon?: IconName;
};

export function Button({ variant = "ghost", size = "md", icon, className, type = "button", children, ...rest }: ButtonProps) {
  const cls = ["btn", `btn-${variant}`, "sl", "squish", size === "sm" ? "is-sm" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} {...rest}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}
