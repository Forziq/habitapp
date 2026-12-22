import { getTodayView } from "@/server/queries";
import { Cockpit } from "./cockpit/Cockpit";

export default async function TodayPage() {
  return <Cockpit {...await getTodayView()} />;
}
