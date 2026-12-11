import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  label: string;
  icon: ReactNode;
  variant?: "glass" | "plain";
  className?: string;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

/** 44 px round icon button. The label becomes its accessible name. */
export function IconButton({ label, icon, variant = "glass", className = "", href, onClick }: Props) {
  const classes = `${variant === "glass" ? "glass" : ""} flex size-11 shrink-0 items-center justify-center rounded-full text-label ${className}`;
  if (href !== undefined) {
    return (
      <Link href={href} aria-label={label} className={classes}>
        {icon}
      </Link>
    );
  }
  return (
    <button type="button" aria-label={label} onClick={onClick} className={classes}>
      {icon}
    </button>
  );
}
