import { getTradingListsView } from "@/server/queries";
import { ListsView } from "./ListsView";

export default async function TradingListsPage() {
  return <ListsView lists={await getTradingListsView()} />;
}
