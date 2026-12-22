import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  selected: boolean;
  className?: string;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

export const chipClass = (selected: boolean) =>
  `inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-field px-3.5 text-sm font-medium transition-colors duration-fast ${
    selected ? "border border-accent bg-accent-soft text-ink" : "row text-ink-2 hover:border-accent"
  }`;

/** One of several choices, or a view to open. */
export function Chip({ children, selected, className = "", href, onClick }: Props) {
  if (href !== undefined) {
    return (
      <Link href={href} aria-current={selected ? "page" : undefined} className={`${chipClass(selected)} ${className}`}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={`${chipClass(selected)} ${className}`}>
      {children}
    </button>
  );
}
