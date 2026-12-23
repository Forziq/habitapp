import { TRADING_SIDES } from "@/lib/trading";
import { getTradingListsView } from "@/server/queries";
import { ListsView } from "./ListsView";

export default async function TradingListsPage({ searchParams }: { searchParams: Promise<{ side?: string }> }) {
  const { side } = await searchParams;
  const view = await getTradingListsView(TRADING_SIDES.find((value) => value === side) ?? "futures_forex");
  // Another side is another set of lists: what was open or picked doesn't carry over.
  return <ListsView key={view.side} {...view} />;
}
