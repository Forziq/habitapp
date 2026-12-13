import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  selected: boolean;
  /** "view" fills with ink (which view you're in), "choice" with the soft accent (a value in a form). */
  kind?: "view" | "choice";
  className?: string;
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never });

const SELECTED = {
  view: "border-ink bg-ink text-ground",
  choice: "border-accent-ring bg-accent-soft text-accent-text",
};

/** A 36 px chip in a 44 px target. */
export function Chip({ children, selected, kind = "view", className = "", href, onClick }: Props) {
  const outer = `group flex h-11 min-w-11 shrink-0 items-center ${className}`;
  const inner = (
    <span
      className={`flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-control border px-3 text-sm font-semibold transition-colors duration-fast ${
        selected ? SELECTED[kind] : "border-line bg-surface text-ink-2 group-hover:bg-raised"
      }`}
    >
      {children}
    </span>
  );
  if (href !== undefined) {
    return (
      <Link href={href} aria-current={selected ? "page" : undefined} className={outer}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={outer}>
      {inner}
    </button>
  );
}
