import { getSettingsView } from "@/server/queries";
import { PhoneHeader } from "../ui";
import { TradingView } from "./TradingView";

export default async function TradingSettingsPage() {
  const { settings } = await getSettingsView();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Trading" />
      <TradingView settings={settings} />
    </div>
  );
}
