// People (Brain): birthdays and initials.
import { daysBetween, isValidDate } from "./day";

export const NAME_MAX = 80;
export const GROUP_MAX = 40;
export const DESCRIPTION_MAX = 160;
export const FACT_MAX = 200;
export const PERSON_NOTES_MAX = 5000;
export const ALIASES_MAX = 10;

/** Today says a birthday is coming this many days before, and one notification does: time enough to find something. */
export const BIRTHDAY_NOTICE_DAYS = 14;
/** The People page looks further ahead. */
export const COMING_UP_DAYS = 30;

export const personHref = (personId: number) => `/brain/people/${personId}`;

/** Any leap year, so 29 February is a day of the year too. */
const LEAP_YEAR = "2000";

/** "2005-03-14", or "03-14" when the year isn't known. */
export function isBirthday(text: string): boolean {
  return isValidDate(text.length === 5 ? `${LEAP_YEAR}-${text}` : text);
}

/** "03-14" → a date that can be written out as a day and a month. */
export const birthdayDate = (birthday: string) => `${LEAP_YEAR}-${birthday.slice(-5)}`;

export type NextBirthday = {
  date: string;
  /** 0: today. */
  daysLeft: number;
  /** null when the year isn't known. */
  turns: number | null;
};

/** The next time it comes round, today included. 29 February is on the 28th in years without one. */
export function nextBirthday(birthday: string, today: string): NextBirthday {
  const monthDay = birthday.slice(-5);
  const inYear = (year: number) => {
    const date = `${year}-${monthDay}`;
    return isValidDate(date) ? date : `${year}-02-28`;
  };
  const thisYear = Number(today.slice(0, 4));
  const date = inYear(thisYear) >= today ? inYear(thisYear) : inYear(thisYear + 1);
  const born = birthday.length === 10 ? Number(birthday.slice(0, 4)) : null;
  return { date, daysLeft: daysBetween(today, date), turns: born === null ? null : Number(date.slice(0, 4)) - born };
}

/** "today", "tomorrow", "in 12 days". */
export function inDays(days: number): string {
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

/** "AO" for Aoife O'Brien, "S" for Sam. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [];
  const first = words.at(0)?.[0] ?? "?";
  return `${first}${words.length > 1 ? words.at(-1)![0] : ""}`.toUpperCase();
}
