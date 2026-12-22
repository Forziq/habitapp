import { getMoneyListsView } from "@/server/queries";
import { MoneyListsScreen } from "./MoneyListsScreen";

export default async function MoneyListsPage() {
  return <MoneyListsScreen {...await getMoneyListsView()} />;
}
