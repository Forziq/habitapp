import { TRADING_SIDES } from "@/lib/trading";
import { getTradingListsView } from "@/server/queries";
import { ListsView } from "./ListsView";
import { SideLook } from "../SideLook";

export default async function TradingListsPage({ searchParams }: { searchParams: Promise<{ side?: string; show?: string }> }) {
  const { side, show } = await searchParams;
  const view = await getTradingListsView(TRADING_SIDES.find((value) => value === side) ?? "futures_forex");
  // Another side is another set of lists: what was open or picked doesn't carry over.
  return (
    <SideLook side={view.side}>
      <ListsView key={view.side} {...view} show={show === "setups" ? "Setups" : undefined} />
    </SideLook>
  );
}
