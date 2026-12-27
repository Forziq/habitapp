import { TZDate } from "@date-fns/tz";

// Calendar days are plain 'YYYY-MM-DD' strings in Europe/Dublin.
export const TIME_ZONE = "Europe/Dublin";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const wallClocks = new Map<string, Intl.DateTimeFormat>();

function wallClock(timeZone: string): Intl.DateTimeFormat {
  const known = wallClocks.get(timeZone);
  if (known) return known;
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  wallClocks.set(timeZone, clock);
  return clock;
}

export type WallParts = { date: string; hour: number; minute: number };

/** Wall-clock date, hour and minute in a time zone for an instant. */
export function zonedParts(now: Date, timeZone: string): WallParts {
  const parts = Object.fromEntries(
    wallClock(timeZone).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

export const dublinParts = (now: Date): WallParts => zonedParts(now, TIME_ZONE);

export function isTimeZone(name: string): boolean {
  try {
    return wallClock(name) !== undefined;
  } catch {
    return false;
  }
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

/** The same day a number of months later, or that month's last day when it's shorter. */
export function addMonthsTo(date: string, count: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const last = new Date(Date.UTC(year, month + count, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + count, Math.min(day, last))).toISOString().slice(0, 10);
}

/** Whole calendar months from one day to a later one, and the days left over. */
export function monthsBetween(from: string, to: string): { months: number; days: number } {
  const [[fromYear, fromMonth], [toYear, toMonth]] = [from, to].map((date) => date.split("-").map(Number));
  let months = (toYear - fromYear) * 12 + toMonth - fromMonth;
  if (addMonthsTo(from, months) > to) months--;
  return { months, days: daysBetween(addMonthsTo(from, months), to) };
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export type WeekStart = "monday" | "sunday";

/** First day of the week containing date. */
export function startOfWeek(date: string, weekStart: WeekStart = "monday"): string {
  const index = weekdayIndex(date);
  return addDays(date, -(weekStart === "monday" ? index : (index + 1) % 7));
}

/**
 * The instant of a wall-clock time ('HH:MM') on a calendar date. A time
 * skipped by the spring change resolves to the hour after; a repeated autumn
 * time resolves to its first occurrence.
 */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hour, minute, timeZone).getTime());
}

export const dublinInstant = (date: string, time: string): Date => zonedInstant(date, time, TIME_ZONE);

/**
 * The instant a time of day happens within an app day. Times before
 * dayEndHour fall after midnight, on the next calendar date.
 */
export function appDayInstant(day: string, time: string, dayEndHour: number): Date {
  const hour = Number(time.slice(0, 2));
  return dublinInstant(hour < dayEndHour ? addDays(day, 1) : day, time);
}

export type DayClock = {
  /** The app day the instant falls in. */
  day: string;
  /** Wall-clock time in Dublin, HH:MM. */
  time: string;
  /** How much of the day has gone, 0 to 1. */
  fraction: number;
  minutesLeft: number;
  /** After midnight, but the day hasn't ended yet. */
  pastMidnight: boolean;
};

/** Where an instant sits in the app day. Days with a clock change are 23 or 25 hours long. */
export function dayClock(now: Date, dayEndHour: number): DayClock {
  const { date, hour, minute } = dublinParts(now);
  const day = dayFor(now, dayEndHour);
  const boundary = `${String(dayEndHour).padStart(2, "0")}:00`;
  const start = dublinInstant(day, boundary).getTime();
  const end = dublinInstant(addDays(day, 1), boundary).getTime();
  return {
    day,
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    fraction: Math.min(1, Math.max(0, (now.getTime() - start) / (end - start))),
    minutesLeft: Math.max(0, Math.ceil((end - now.getTime()) / 60_000)),
    pastMidnight: date !== day,
  };
}

/** When an app day starts and when the next one does (the day-end hour on both dates, in Dublin). */
export function appDayRange(day: string, dayEndHour: number): { start: Date; end: Date } {
  const time = `${String(dayEndHour).padStart(2, "0")}:00`;
  return { start: dublinInstant(day, time), end: dublinInstant(addDays(day, 1), time) };
}
