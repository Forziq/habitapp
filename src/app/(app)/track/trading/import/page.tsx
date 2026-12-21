import { getTradeImportView } from "@/server/queries";
import { ImportView } from "./ImportView";

export default async function TradeImportPage() {
  return <ImportView {...await getTradeImportView()} />;
}
