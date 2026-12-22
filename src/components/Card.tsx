import type { ReactNode } from "react";

/** A glass panel. `hero` is for the page's one big thing. */
export function Card({ children, hero, className = "", as: Tag = "div", ...rest }: {
  children: ReactNode;
  hero?: boolean;
  className?: string;
  as?: "div" | "section" | "aside" | "form";
  id?: string;
  "aria-labelledby"?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag className={`glass min-w-0 ${hero ? "glass-strong rounded-hero" : "rounded-panel"} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}
