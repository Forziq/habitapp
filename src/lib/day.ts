import { TZDate } from "@date-fns/tz";

// Calendar days are plain 'YYYY-MM-DD' strings in Europe/Dublin.
export const TIME_ZONE = "Europe/Dublin";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const wallClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Wall-clock date, hour and minute in Dublin for an instant. */
export function dublinParts(now: Date): { date: string; hour: number; minute: number } {
  const parts = Object.fromEntries(
    wallClock.formatToParts(now).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/**
 * The app's "today". The day runs until dayEndHour (Dublin wall clock), so at
 * 01:30 with dayEndHour 4 it is still yesterday. Comparing wall-clock hours
 * means DST changes need no special handling.
 */
export function dayFor(now: Date, dayEndHour: number): string {
  const { date, hour } = dublinParts(now);
  return hour < dayEndHour ? addDays(date, -1) : date;
}

export function isValidDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** Monday of the week containing date. */
export function startOfWeek(date: string): string {
  return addDays(date, -weekdayIndex(date));
}

/**
 * The instant of a Dublin wall-clock time ('HH:MM') on a calendar date. A time
 * skipped by the spring change resolves to the hour after; a repeated autumn
 * time resolves to its first occurrence.
 */
export function dublinInstant(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hour, minute, TIME_ZONE).getTime());
}

/**
 * The instant a time of day happens within an app day. Times before
 * dayEndHour fall after midnight, on the next calendar date.
 */
export function appDayInstant(day: string, time: string, dayEndHour: number): Date {
  const hour = Number(time.slice(0, 2));
  return dublinInstant(hour < dayEndHour ? addDays(day, 1) : day, time);
}
