// Birthdays and countdowns as days in a calendar: for the calendar link and for Upcoming.
import { countsTo, COUNTDOWNS_HREF } from "@/lib/countdowns";
import { addDays } from "@/lib/day";
import type { CalendarDay } from "@/lib/calendar";
import { nextBirthday, personHref } from "@/lib/people";
import { countdownRows } from "./countdowns";
import { birthdayPeople } from "./people";

/** A birthday that was is kept this long. */
const BIRTHDAYS_BACK = 4 * 7;
const NEXT = 2;

type Mark = Omit<CalendarDay, "url"> & { href: string };

/** Everyone's birthday, written out: any from the last four weeks and the next two. A yearly rule would skip 29 February and couldn't say the age. */
export function birthdayMarks(today: string): Mark[] {
  return birthdayPeople().flatMap(({ id, name, birthday, createdAt }) => {
    const found = [nextBirthday(birthday, addDays(today, -BIRTHDAYS_BACK))];
    while (found.filter(({ date }) => date >= today).length < NEXT) found.push(nextBirthday(birthday, addDays(found.at(-1)!.date, 1)));
    return found.map(({ date, turns }) => ({
      uid: `birthday-${id}-${date.slice(0, 4)}`,
      title: `${name}’s birthday`,
      description: turns !== null && turns > 0 ? `Turns ${turns}` : "",
      date,
      time: null,
      updatedAt: createdAt,
      href: personHref(id),
    }));
  });
}

/** Countdowns, those that are over too. A yearly one has its next two dates. */
export function countdownMarks(today: string): Mark[] {
  return countdownRows().flatMap((row) => {
    const { id, name, time, updatedAt, yearly } = row;
    const first = countsTo(row, today);
    const dates = yearly ? [first, countsTo(row, addDays(first, 1))] : [first];
    return dates.map((date) => ({ uid: yearly ? `countdown-${id}-${date.slice(0, 4)}` : `countdown-${id}`, title: name, description: "", date, time, updatedAt, href: COUNTDOWNS_HREF }));
  });
}

export type DayMark = { key: string; kind: "birthday" | "countdown"; title: string; note: string; date: string; time: string | null; href: string };

/** Both between two days, for Upcoming. */
export function marksBetween(from: string, to: string, today: string): DayMark[] {
  const inRange = (kind: DayMark["kind"], marks: Mark[]) => marks.filter(({ date }) => from <= date && date <= to).map(({ uid, title, description, date, time, href }) => ({ key: uid, kind, title, note: description, date, time, href }));
  return [...inRange("birthday", birthdayMarks(today)), ...inRange("countdown", countdownMarks(today))].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}
