import { getSettingsView } from "@/server/queries";
import { PhoneHeader } from "../ui";
import { AppearanceView } from "./AppearanceView";

export default async function AppearancePage() {
  const { settings } = await getSettingsView();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Appearance" />
      <AppearanceView settings={settings} />
    </div>
  );
}
