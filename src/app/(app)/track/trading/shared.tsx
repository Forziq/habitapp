import type { ReactNode } from "react";
import { formatPnl, formatR, type TradeKind } from "@/lib/trading";

export const RANGES = [
  { value: "7", label: "7 days", days: 7 },
  { value: "30", label: "30 days", days: 30 },
  { value: "90", label: "90 days", days: 90 },
  { value: "all", label: "All", days: null },
] as const;

/** Backtests carry the chart's dates, often years back, so they show every date unless one is picked. */
export function defaultRange(kind: TradeKind | undefined, otherwise: "30" | "90") {
  return kind === "backtest" ? "all" : otherwise;
}

export function rangeOf(value: string | string[] | undefined, fallback: "30" | "90" | "all") {
  return RANGES.find((range) => range.value === value) ?? RANGES.find((range) => range.value === fallback)!;
}

/** Signed money; a loss is red as well as negative. A closed trade can have no P&L, e.g. a backtest. */
export function Pnl({ minor, currency, open = true, className = "" }: { minor: number | null; currency: string; open?: boolean; className?: string }) {
  if (minor === null) return <span className={`text-ink-2 ${className}`}>{open ? "Open" : "No P&L"}</span>;
  return <span className={`mono ${minor < 0 ? "text-danger" : "text-ink"} ${className}`}>{formatPnl(minor, currency)}</span>;
}

export function RValue({ r }: { r: number | null }) {
  return <span className="mono">{r === null ? "–" : formatR(r)}</span>;
}

/** A term and its value, for the facts of a trade or plan. read: Claude read it from a screenshot. */
export function Fact({ label, read, children }: { label: string; read?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-ink-3">{label}</dt>
      <dd className="mt-0.5 break-words">
        {children}
        {read && <span className="text-small block text-ink-2">From screenshot</span>}
      </dd>
    </div>
  );
}
