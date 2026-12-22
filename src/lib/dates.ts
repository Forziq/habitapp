// Dates as the app writes them, from YYYY-MM-DD strings and independent of the viewer's time zone.
import { addDays, dublinParts } from "./day";

function formatter(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
  // Without Intl's comma after the weekday, and with every short month three letters long.
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`)).replace(",", "").replace(/Sept\b/, "Sep");
}

/** "Mon 7 Dec" */
export const shortDate = formatter({ weekday: "short", day: "numeric", month: "short" });
/** "7 Dec" */
export const dayMonth = formatter({ day: "numeric", month: "short" });
/** "Sunday 13 December" */
export const longDate = formatter({ weekday: "long", day: "numeric", month: "long" });
/** "Sunday" */
export const weekdayName = formatter({ weekday: "long" });
/** "13 December" */
export const dayMonthLong = formatter({ day: "numeric", month: "long" });

/** "13 Dec 2026" */
export const fullDate = formatter({ day: "numeric", month: "short", year: "numeric" });

const longMonth = formatter({ month: "long" });

/** "December", or "December 2025" once the year has changed. month: YYYY-MM. */
export function monthName(month: string, today: string): string {
  const name = longMonth(`${month}-01`);
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`;
}

/** "Today", "Tomorrow" or "Fri 18 Dec". `today` is the app's day. */
export function relativeDay(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return shortDate(date);
}

/** The Dublin date and HH:MM of an instant. */
export function instantParts(iso: string): { date: string; time: string } {
  const { date, hour, minute } = dublinParts(new Date(iso));
  return { date, time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

/** "Today", "Yesterday" or "Fri 11 Dec", by the calendar in Dublin. */
export function dayLabel(date: string, now: number): string {
  const today = dublinParts(new Date(now)).date;
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return date.slice(0, 4) === today.slice(0, 4) ? shortDate(date) : fullDate(date);
}

/** "just now", "20 min ago", "today 08:02", "yesterday 19:44" or "Fri 11 Dec 09:12". */
export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const { date, time } = instantParts(iso);
  const day = dayLabel(date, now);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} ${time}`;
}

/** "6 h 20 m", or "20 m" in the last hour. */
export function hoursAndMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${String(minutes % 60).padStart(2, "0")} m` : `${minutes} m`;
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
