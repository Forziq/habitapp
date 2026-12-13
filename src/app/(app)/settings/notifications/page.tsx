import { getSettingsView } from "@/server/queries";
import { NotificationsSection } from "../NotificationsSection";
import { PhoneHeader } from "../ui";

export default async function NotificationsPage() {
  const { settings, notifications } = await getSettingsView();
  return (
    <div className="space-y-5">
      <PhoneHeader title="Notifications" />
      <NotificationsSection settings={settings} {...notifications} />
    </div>
  );
}
