import { getJournalView } from "@/server/queries";
import { isTradeKind } from "@/lib/trading";
import { JournalView } from "./JournalView";
import { defaultRange, rangeOf } from "./shared";

type Search = Promise<{ days?: string; source?: string; kind?: string; tag?: string }>;

export default async function TradingPage({ searchParams }: { searchParams: Search }) {
  const { days, source, kind: asked, tag } = await searchParams;
  const kind = isTradeKind(asked) ? asked : undefined;
  const range = rangeOf(days, defaultRange(kind, "30"));
  const market = source === "futures" || source === "forex" ? source : undefined;
  const view = await getJournalView({ days: range.days, source: market, kind, tag: tag || undefined });
  return <JournalView {...view} range={range.value} source={market ?? ""} kind={kind ?? ""} tag={tag ?? ""} />;
}
