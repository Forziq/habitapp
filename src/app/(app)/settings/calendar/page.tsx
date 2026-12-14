import { getSettingsView } from "@/server/queries";
import { CalendarSection } from "../CalendarSection";
import { ConnectedCalendars } from "../ConnectedCalendars";
import { PhoneHeader } from "../ui";

export default async function CalendarPage() {
  const { now, calendarUrl, calendars } = await getSettingsView();
  return (
    <div className="space-y-5">
      <PhoneHeader title="Calendar" />
      <CalendarSection calendarUrl={calendarUrl} />
      <ConnectedCalendars now={now} calendars={calendars} />
    </div>
  );
}
