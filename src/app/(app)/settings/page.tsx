import { getSettingsView } from "@/server/queries";
import { SettingsView } from "./SettingsView";

export default async function SettingsPage() {
  return <SettingsView {...await getSettingsView()} />;
}
