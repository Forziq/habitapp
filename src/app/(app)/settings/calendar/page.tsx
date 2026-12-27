import { getSettingsView } from "@/server/queries";
import { CalendarSection } from "../CalendarSection";
import { ConnectedCalendars } from "../ConnectedCalendars";
import { PhoneHeader } from "../ui";

export default async function CalendarPage() {
  const { now, calendarUrl, calendars, settings } = await getSettingsView();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Calendars" />
      <CalendarSection calendarUrl={calendarUrl} settings={settings} />
      <ConnectedCalendars now={now} calendars={calendars} />
    </div>
  );
}
