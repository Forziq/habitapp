import type { ReactNode } from "react";
import { formatPnl, formatR } from "@/lib/trading";

export const RANGES = [
  { value: "7", label: "7 days", days: 7 },
  { value: "30", label: "30 days", days: 30 },
  { value: "90", label: "90 days", days: 90 },
  { value: "all", label: "All", days: null },
] as const;

export function rangeOf(value: string | string[] | undefined, fallback: "30" | "90") {
  return RANGES.find((range) => range.value === value) ?? RANGES.find((range) => range.value === fallback)!;
}

/** Signed money; a loss is red as well as negative. */
export function Pnl({ minor, currency, className = "" }: { minor: number | null; currency: string; className?: string }) {
  if (minor === null) return <span className={`text-ink-2 ${className}`}>Open</span>;
  return <span className={`mono ${minor < 0 ? "text-danger" : "text-ink"} ${className}`}>{formatPnl(minor, currency)}</span>;
}

export function RValue({ r }: { r: number | null }) {
  return <span className="mono">{r === null ? "–" : formatR(r)}</span>;
}

/** A term and its value, for the facts of a trade or session. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-ink-3">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}
