import { getSettingsView } from "@/server/queries";
import { CalendarSection } from "../CalendarSection";
import { PhoneHeader } from "../ui";

export default async function CalendarPage() {
  const { calendarUrl } = await getSettingsView();
  return (
    <div className="space-y-5">
      <PhoneHeader title="Calendar" />
      <CalendarSection calendarUrl={calendarUrl} />
    </div>
  );
}
