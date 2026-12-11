import { getSettingsView } from "@/server/queries";
import { SettingsView } from "./SettingsView";

export default async function SettingsPage() {
  const { settings, passkeys, notifications, calendarUrl } = await getSettingsView();
  return (
    <SettingsView settings={settings} passkeys={passkeys} notifications={notifications} calendarUrl={calendarUrl} />
  );
}
