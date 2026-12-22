import { ArrowDownRight, ArrowUpRight, Crosshair } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { formatPnl, formatR, type TradeKind } from "@/lib/trading";
import type { TradeRow } from "@/server/services/trading";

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

/** Signed money, green or red as well as signed. A closed trade can have no P&L, e.g. a backtest. */
export function Pnl({ minor, currency, open = true, className = "" }: { minor: number | null; currency: string; open?: boolean; className?: string }) {
  if (minor === null) return <span className={`text-ink-2 ${className}`}>{open ? "Open" : "No P&L"}</span>;
  return <span className={`mono whitespace-nowrap font-medium ${minor < 0 ? "text-danger" : minor > 0 ? "text-ok-text" : "text-ink-2"} ${className}`}>{formatPnl(minor, currency)}</span>;
}

export function RValue({ r }: { r: number | null }) {
  return <span className="mono">{r === null ? "–" : formatR(r)}</span>;
}

type Netted = Pick<TradeRow, "kind" | "netMinor" | "currency" | "r">;

/** What the trades came to: the real ones if there are any, otherwise paper. Backtests never count. The largest currency first. */
export function netOf(trades: Netted[]): { sums: { currency: string; minor: number }[]; r: number | null; won: number; paper: boolean } {
  const live = trades.filter((trade) => trade.kind === "live");
  const counted = live.length > 0 ? live : trades.filter((trade) => trade.kind === "paper");
  const byCurrency = new Map<string, number>();
  for (const { currency, netMinor } of counted) if (netMinor !== null) byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + netMinor);
  const rs = counted.flatMap((trade) => (trade.r === null ? [] : [trade.r]));
  return {
    sums: [...byCurrency].map(([currency, minor]) => ({ currency, minor })).sort((a, b) => Math.abs(b.minor) - Math.abs(a.minor)),
    r: rs.length > 0 ? rs.reduce((sum, r) => sum + r, 0) : null,
    won: counted.filter((trade) => (trade.netMinor ?? 0) > 0).length,
    paper: live.length === 0 && counted.length > 0,
  };
}

/** The one big number of a trading page. */
export function NetFigure({ minor, currency, className = "" }: { minor: number; currency: string; className?: string }) {
  const { length } = formatPnl(minor, currency);
  // An amount in SOL is the longest, and has to fit the narrow column beside a trade's screenshots.
  const size = `${length > 9 ? "text-[2.25rem]" : "text-[3.25rem]"} ${length > 10 ? "desk:text-[2.5rem]" : "desk:text-[3.5rem]"}`;
  return <Pnl minor={minor} currency={currency} className={`block ${size} leading-tight tracking-[-0.03em] ${className}`} />;
}

/** A term and its value, for the facts of a trade or plan. read: Claude read it from a screenshot. */
export function Fact({ label, read, children }: { label: string; read?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5">
      <dt className="eyebrow text-[0.6875rem]! text-ink-2!">{label}</dt>
      <dd className="font-medium wrap-anywhere">
        {children}
        {read && <span className="mt-1 block"><Badge tone="accent">From screenshot</Badge></span>}
      </dd>
    </div>
  );
}

/** Which way a trade went, in a small tile. A plan has a dashed one, so it never looks like a trade. */
export function DirectionTile({ direction, plan }: { direction: "long" | "short" | null; plan?: boolean }) {
  const Icon = plan ? Crosshair : direction === "short" ? ArrowDownRight : ArrowUpRight;
  return (
    <span className={`grid size-10 place-items-center rounded-field ${plan ? "border border-dashed border-ink-3 text-ink-2" : "bg-track"}`}>
      <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />
    </span>
  );
}
