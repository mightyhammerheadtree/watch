import type { HTMLAttributes, ReactNode } from "react";
import "./ui.css";

type KeycapProps = HTMLAttributes<HTMLElement> & { children: ReactNode };

export function Keycap({ children, className, ...rest }: KeycapProps) {
  return <kbd className={["keycap", className ?? ""].filter(Boolean).join(" ")} {...rest}>{children}</kbd>;
}
