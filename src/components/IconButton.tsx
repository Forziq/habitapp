import Link from "next/link";
import type { AriaAttributes, ReactNode } from "react";

type Props = {
  label: string;
  icon: ReactNode;
  variant?: "outline" | "plain" | "primary";
  disabled?: boolean;
  className?: string;
} & Pick<AriaAttributes, "aria-haspopup" | "aria-expanded" | "aria-controls"> & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

const VARIANTS = {
  outline: "border border-line bg-surface text-ink hover:bg-raised",
  plain: "text-ink hover:bg-raised",
  primary: "bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-press",
};

/** 44 px square icon button. The label becomes its accessible name. */
export function IconButton({ label, icon, variant = "outline", disabled, className = "", href, onClick, ...aria }: Props) {
  const classes = `flex size-11 shrink-0 items-center justify-center rounded-control transition-[background-color,color,scale] duration-fast ease-standard active:scale-[0.97] ${VARIANTS[variant]} ${className}`;
  if (href !== undefined) {
    return (
      <Link href={href} aria-label={label} className={classes}>
        {icon}
      </Link>
    );
  }
  return (
    <button type="button" aria-label={label} {...aria} disabled={disabled} onClick={onClick} className={`${classes} disabled:text-ink-3 disabled:opacity-50`}>
      {icon}
    </button>
  );
}
