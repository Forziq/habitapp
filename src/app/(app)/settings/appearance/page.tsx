import { getPageTaste, getSettingsView } from "@/server/queries";
import { PhoneHeader } from "../ui";
import { AppearanceView } from "./AppearanceView";

export default async function AppearancePage() {
  const [{ settings }, taste] = await Promise.all([getSettingsView(), getPageTaste()]);
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Appearance" />
      <AppearanceView settings={settings} taste={taste} />
    </div>
  );
}
