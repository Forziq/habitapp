import { isMonth } from "@/lib/money";
import { LOGGED_SOURCES } from "@/lib/trading";
import { getJournalView, STATS_RANGES } from "@/server/queries";
import { JournalView } from "./JournalView";
import { SideLook } from "./SideLook";

type Search = Promise<{ view?: string; kind?: string; month?: string; days?: string; source?: string; tag?: string; currency?: string }>;

export default async function TradingPage({ searchParams }: { searchParams: Search }) {
  const { view, kind, month, days, source, tag, currency } = await searchParams;
  return (
    <SideLook side="futures_forex">
      <JournalView
        {...await getJournalView({
          view: view === "desk" || view === "journal" ? view : undefined,
          backtests: kind === "backtest",
          month: isMonth(month) ? month : undefined,
          range: STATS_RANGES.find((value) => value === days) ?? "month",
          source: LOGGED_SOURCES.find((value) => value === source),
          tag: tag || undefined,
          currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined,
        })}
      />
    </SideLook>
  );
}
