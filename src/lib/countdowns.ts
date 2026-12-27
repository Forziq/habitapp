// Countdowns (Grow): how long until a day or a moment, the way each one is set to say it.
import { addDays, addMonthsTo, daysBetween, dublinInstant, dublinParts, isValidDate, monthsBetween } from "./day";

export const COUNTDOWN_FORMATS = ["days", "months", "live"] as const;
export type CountdownFormat = (typeof COUNTDOWN_FORMATS)[number];
export const FORMAT_LABELS: Record<CountdownFormat, string> = { days: "Days", months: "Months", live: "Live" };

/** Days before its date that one moves to the top of the cockpit. null: it never does. */
export const NEAR_DAYS = [1, 3, 7, 14, 30] as const;
export const DEFAULT_NEAR = 7;

/** How many the cockpit has room for. */
export const COCKPIT_MAX = 3;

export const COUNTDOWNS_HREF = "/grow/countdowns";

/** What a countdown is worked out from. time: Dublin, null for the start of the day. */
export type Counted = { date: string; time: string | null; yearly: boolean };

/** The moment, and the two days it is: by the calendar, and by the app, whose day can end after midnight. */
export type CountdownClock = { now: number; today: string };

/** The date it counts to now: the next one of a yearly one, on 28 February in a year without the 29th. */
export function countsTo({ date, yearly }: Counted, today: string): string {
  if (!yearly || date >= today) return date;
  const years = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  const thisYear = addMonthsTo(date, years * 12);
  return thisYear >= today ? thisYear : addMonthsTo(date, (years + 1) * 12);
}

export type CountdownState = "coming" | "today" | "past";

/** It says today from its moment on, until the app's day ends. */
export function countdownState(one: Counted, { now, today }: CountdownClock): CountdownState {
  const date = countsTo(one, today);
  if (date < today) return "past";
  return now >= dublinInstant(date, one.time ?? "00:00").getTime() ? "today" : "coming";
}

/** What is left. rest: milliseconds under a day, only until a moment. */
export type Left = { days: number; months: number; monthDays: number; hours: number; minutes: number; seconds: number };

/** Whole days by the calendar and the clock, so a day in which the clocks change is still one. */
export function timeLeft(one: Counted, { now, today }: CountdownClock): Left {
  const date = countsTo(one, today);
  const time = one.time ?? "00:00";
  const from = dublinParts(new Date(now)).date;
  let days = Math.max(0, daysBetween(from, date));
  if (days > 0 && dublinInstant(addDays(date, -days), time).getTime() < now) days--;
  const rest = Math.max(0, dublinInstant(addDays(date, -days), time).getTime() - now);
  const { months, days: monthDays } = from < date ? monthsBetween(from, date) : { months: 0, days: 0 };
  return { days, months, monthDays, hours: Math.floor(rest / 3_600_000), minutes: Math.floor(rest / 60_000) % 60, seconds: Math.floor(rest / 1000) % 60 };
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** "12 days", "2 months, 3 days", or "5 hours" on its own day. Live ones say this to a screen reader, without the seconds. */
export function countdownWords(one: Counted & { format: CountdownFormat }, clock: CountdownClock): string {
  const state = countdownState(one, clock);
  if (state === "today") return "Today";
  const date = countsTo(one, clock.today);
  const calendar = dublinParts(new Date(clock.now)).date;
  if (state === "past") return `${plural(daysBetween(date, calendar), "day")} ago`;
  const days = daysBetween(calendar, date);
  // On the day itself, before its time.
  if (days <= 0) {
    const { hours, minutes } = timeLeft(one, clock);
    return hours > 0 ? plural(hours, "hour") : plural(Math.max(1, minutes), "minute");
  }
  if (one.format !== "months") return plural(days, "day");
  const { months, monthDays } = timeLeft(one, clock);
  return [months > 0 && plural(months, "month"), (monthDays > 0 || months === 0) && plural(monthDays, "day")].filter(Boolean).join(", ");
}

/** Whether it stands at the top of the cockpit now. */
export function isNear(one: Counted & { nearDays: number | null }, today: string): boolean {
  const left = daysBetween(today, countsTo(one, today));
  return one.nearDays !== null && left >= 0 && left <= one.nearDays;
}

export const isCountdownDate = (text: string): boolean => isValidDate(text);
