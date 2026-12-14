import ical, { type DateWithTimeZone, type ParameterValue, type VEvent } from "node-ical";
import { addDays, dublinInstant, dublinParts, TIME_ZONE } from "@/lib/day";
import { CalendarFetchError } from "./calendar-fetch";

// Turns the text of someone else's calendar into events with Dublin days and times.

const MAX_EVENTS = 5000;
const MAX_TEXT = 200;
const MAX_DESCRIPTION = 2000;
/** A calendar that takes longer than this to work through isn't a normal one. */
const TIME_BUDGET_MS = 5000;

export type CalendarEvent = {
  title: string;
  location: string;
  date: string;
  /** null: all day. */
  start: string | null;
  /** The last day it's on. */
  endDate: string;
  end: string | null;
};

/** With what only the timetable link needs. */
export type DetailedEvent = CalendarEvent & { uid: string; description: string; categories: string[] };

const text = (value: ParameterValue | undefined) => String((typeof value === "object" ? value?.val : value) ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);

/** Longer text with its line breaks. Some calendars write it as HTML. */
const lines = (value: ParameterValue | undefined) =>
  String((typeof value === "object" ? value?.val : value) ?? "").slice(0, MAX_DESCRIPTION).replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "").trim();

/** The calendar day of an all-day date, in the time zone it was read in. */
function wholeDay(date: DateWithTimeZone): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: date.tz ?? process.env.TZ ?? TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function wallClock(date: Date): { date: string; time: string } {
  const parts = dublinParts(date);
  return { date: parts.date, time: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}` };
}

function days(start: DateWithTimeZone, end: DateWithTimeZone, allDay: boolean): Omit<CalendarEvent, "title" | "location"> {
  if (allDay) {
    const date = wholeDay(start);
    // The end of an all-day event is the day after it.
    const last = addDays(wholeDay(end), -1);
    return { date, start: null, endDate: last > date ? last : date, end: null };
  }
  const from = wallClock(start);
  const to = wallClock(end < start ? start : end);
  // Ending at midnight is still the day before.
  const endDate = to.time === "00:00" && to.date > from.date ? addDays(to.date, -1) : to.date;
  return { date: from.date, start: from.time, endDate, end: to.time };
}

/** The events that touch the days from `from` to `to`, repeats written out. Throws a CalendarFetchError. */
export async function readCalendar(body: string, from: string, to: string): Promise<CalendarEvent[]> {
  return (await readEvents(body, from, to)).map(({ title, location, date, start, endDate, end }) => ({ title, location, date, start, endDate, end }));
}

/** The same with each event's id, description and categories. */
export async function readEvents(body: string, from: string, to: string): Promise<DetailedEvent[]> {
  if (!/^﻿?\s*BEGIN:VCALENDAR/i.test(body)) throw new CalendarFetchError("That link doesn't lead to a calendar. Copy the private iCal address.");
  const deadline = performance.now() + TIME_BUDGET_MS;
  const window = { from: dublinInstant(from, "00:00"), to: dublinInstant(addDays(to, 1), "00:00") };
  const calendar = await ical.async.parseICS(body);
  const events: DetailedEvent[] = [];
  for (const component of Object.values(calendar)) {
    if (component?.type !== "VEVENT") continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(component as VEvent, { ...window, expandOngoing: true });
    } catch {
      continue; // A date or rule that makes no sense. The rest of the calendar still does.
    }
    for (const { start, end, isFullDay, event, summary } of instances) {
      if (event.status === "CANCELLED") continue;
      const when = days(start, end, isFullDay);
      if (when.endDate < from || when.date > to) continue;
      events.push({
        uid: String(event.uid ?? ""),
        title: text(summary) || "Busy",
        location: text(event.location),
        description: lines(event.description),
        categories: (event.categories ?? []).map((category) => text(category)),
        ...when,
      });
    }
    if (events.length > MAX_EVENTS || performance.now() > deadline) throw new CalendarFetchError("The calendar has too many events to read.");
  }
  return events;
}
