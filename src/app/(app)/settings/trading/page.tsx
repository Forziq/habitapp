import { getMetaTraderView, getSettingsView } from "@/server/queries";
import { PhoneHeader } from "../ui";
import { MetaTraderSection } from "./MetaTraderSection";
import { TradingView } from "./TradingView";

export default async function TradingSettingsPage() {
  const [{ settings }, metaTrader] = await Promise.all([getSettingsView(), getMetaTraderView()]);
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Trading" />
      <TradingView settings={settings} />
      <MetaTraderSection {...metaTrader} />
    </div>
  );
}
