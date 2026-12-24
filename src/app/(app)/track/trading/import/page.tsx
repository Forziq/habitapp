import { getTradeImportView } from "@/server/queries";
import { ImportView } from "./ImportView";
import { SideLook } from "../SideLook";

export default async function TradeImportPage() {
  return (
    <SideLook side="futures_forex">
      <ImportView {...await getTradeImportView()} />
    </SideLook>
  );
}
