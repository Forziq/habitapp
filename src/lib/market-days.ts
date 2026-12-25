// The days Egor doesn't trade futures and forex: weekends and US bank holidays. Worked out, so any year is known.
import { addDays, weekdayIndex } from "./day";

export type MarketClosed = { why: "weekend" | "holiday"; /** "Christmas Day", or "Weekend". */ name: string };

const [MONDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY] = [0, 3, 4, 5, 6];

const dateOf = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The nth of a weekday in a month. */
function nth(year: number, month: number, weekday: number, n: number): string {
  const first = dateOf(year, month, 1);
  return addDays(first, ((weekday - weekdayIndex(first) + 7) % 7) + 7 * (n - 1));
}

/** The Friday before Easter Sunday, by the anonymous Gregorian algorithm. */
function goodFriday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return addDays(dateOf(year, Math.floor(f / 31), (f % 31) + 1), -2);
}

/**
 * A holiday on a Sunday is kept on the Monday. On a Saturday the banks don't move it, but the exchange
 * closes on the Friday, except at New Year.
 */
function kept(date: string, exchange: boolean): string {
  const weekday = weekdayIndex(date);
  if (weekday === SUNDAY) return addDays(date, 1);
  return weekday === SATURDAY && exchange ? addDays(date, -1) : date;
}

function holidaysOf(year: number): Map<string, string> {
  const lastOfMay = dateOf(year, 5, 31);
  return new Map([
    [kept(dateOf(year, 1, 1), false), "New Year’s Day"],
    [nth(year, 1, MONDAY, 3), "Martin Luther King Jr. Day"],
    [nth(year, 2, MONDAY, 3), "Presidents’ Day"],
    // Not a bank holiday, but New York is shut.
    [goodFriday(year), "Good Friday"],
    [addDays(lastOfMay, -weekdayIndex(lastOfMay)), "Memorial Day"],
    [kept(dateOf(year, 6, 19), true), "Juneteenth"],
    [kept(dateOf(year, 7, 4), true), "Independence Day"],
    [nth(year, 9, MONDAY, 1), "Labor Day"],
    [nth(year, 10, MONDAY, 2), "Columbus Day"],
    [kept(dateOf(year, 11, 11), false), "Veterans Day"],
    [nth(year, 11, THURSDAY, 4), "Thanksgiving"],
    [kept(dateOf(year, 12, 25), true), "Christmas Day"],
  ]);
}

const years = new Map<number, Map<string, string>>();

/** Why the market is closed on a day, or null when it's open. */
export function marketClosed(day: string): MarketClosed | null {
  if (weekdayIndex(day) > FRIDAY) return { why: "weekend", name: "Weekend" };
  const year = Number(day.slice(0, 4));
  let holidays = years.get(year);
  if (!holidays) years.set(year, (holidays = holidaysOf(year)));
  const name = holidays.get(day);
  return name === undefined ? null : { why: "holiday", name };
}

/** The first day after this one that the market is open. */
export function nextMarketDay(day: string): string {
  let next = addDays(day, 1);
  while (marketClosed(next)) next = addDays(next, 1);
  return next;
}
