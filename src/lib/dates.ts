// Dates as the app writes them, from YYYY-MM-DD strings and independent of the viewer's time zone.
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

/** "6 h 20 m", or "20 m" in the last hour. */
export function hoursAndMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${String(minutes % 60).padStart(2, "0")} m` : `${minutes} m`;
}
