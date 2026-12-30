import { Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  selected: boolean;
  /** Claude's idea, not his choice yet: dashed, with its mark. */
  suggested?: boolean;
  className?: string;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

export const chipClass = (selected: boolean, suggested = false) =>
  `inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-field px-3.5 text-sm font-medium transition-colors duration-fast ${
    selected ? "border border-accent bg-accent-soft text-ink" : suggested ? "border border-dashed border-ink-2 text-ink hover:border-accent" : "row text-ink-2 hover:border-accent"
  }`;

/** One of several choices, or a view to open. */
export function Chip({ children, selected, suggested = false, className = "", href, onClick }: Props) {
  if (href !== undefined) {
    return (
      <Link href={href} aria-current={selected ? "page" : undefined} className={`${chipClass(selected)} ${className}`}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={`${chipClass(selected, suggested)} ${className}`}>
      {suggested && <Sparkles aria-hidden strokeWidth={1.8} className="size-3.5" />}
      {children}
      {suggested && <span className="sr-only">(Claude’s idea)</span>}
    </button>
  );
}
