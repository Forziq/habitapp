import { getJournalView } from "@/server/queries";
import { JournalView } from "./JournalView";
import { rangeOf } from "./shared";

type Search = Promise<{ days?: string; source?: string; tag?: string }>;

export default async function TradingPage({ searchParams }: { searchParams: Search }) {
  const { days, source, tag } = await searchParams;
  const range = rangeOf(days, "30");
  const market = source === "futures" || source === "forex" ? source : undefined;
  const view = await getJournalView({ days: range.days, source: market, tag: tag || undefined });
  return <JournalView {...view} range={range.value} source={market ?? ""} tag={tag ?? ""} />;
}
