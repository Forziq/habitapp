import { isMonth } from "@/lib/money";
import { TRADE_SOURCES } from "@/lib/trading";
import { getJournalView, STATS_RANGES } from "@/server/queries";
import { JournalView } from "./JournalView";

type Search = Promise<{ kind?: string; month?: string; days?: string; source?: string; tag?: string; currency?: string }>;

export default async function TradingPage({ searchParams }: { searchParams: Search }) {
  const { kind, month, days, source, tag, currency } = await searchParams;
  return (
    <JournalView
      {...await getJournalView({
        backtests: kind === "backtest",
        month: isMonth(month) ? month : undefined,
        range: STATS_RANGES.find((value) => value === days) ?? "90",
        source: TRADE_SOURCES.find((value) => value === source),
        tag: tag || undefined,
        currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined,
      })}
    />
  );
}
