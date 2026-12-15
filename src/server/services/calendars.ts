import { and, asc, eq, gte, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { externalCalendars, externalEvents, type ExternalCalendar } from "@/db/schema";
import { TONES, type Tone } from "@/lib/classes";
import { addDays } from "@/lib/day";
import { CalendarFetchError, calendarUrl, fetchCalendar } from "@/server/calendar-fetch";
import { readCalendar, type CalendarEvent } from "@/server/calendar-read";
import { seal, unseal } from "@/server/secret-box";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { reportError } from "@/server/report-error";

const REFRESH_MS = 30 * 60_000;
const MAX_CALENDARS = 10;
/** The days kept from each calendar, around today. */
const DAYS_BACK = 7;
const DAYS_AHEAD = 92;
/** How far ahead Upcoming shows events. */
export const UPCOMING_DAYS = 30;
const PURPOSE = "calendar link";

export type CalendarItem = {
  id: number;
  name: string;
  colour: Tone;
  /** The site it comes from. The rest of the link is secret. */
  host: string;
  lastFetchedAt: string | null;
  error: string | null;
};

/** An event on one day. A longer one has an entry for each day it's on. */
export type EventOnDay = {
  calendarId: number;
  calendar: string;
  colour: Tone;
  title: string;
  location: string;
  date: string;
  /** null when it started on an earlier day. With end also null it lasts all day. */
  start: string | null;
  /** null when it ends on a later day. */
  end: string | null;
};

export const calendarFields = z.object({
  name: z.string().trim().min(1, "Give the calendar a name.").max(40),
  url: z.string().trim().min(1, "Paste the calendar's link.").max(2000).describe("The calendar's private iCal link (https or webcal). It's stored encrypted and never shown again."),
  colour: z.enum(TONES).describe("Chosen if left out."),
});
export const calendarInput = calendarFields.partial({ colour: true });
export const calendarPatch = calendarFields.omit({ url: true }).partial();
export type CalendarInput = z.input<typeof calendarInput>;
export type CalendarPatch = z.input<typeof calendarPatch>;

const notDeleted = isNull(externalCalendars.deletedAt);

const linkOf = (row: ExternalCalendar) => unseal(row.encryptedUrl, PURPOSE);

function rows(): ExternalCalendar[] {
  return getDb().select().from(externalCalendars).where(notDeleted).orderBy(asc(externalCalendars.id)).all();
}

function toItem(row: ExternalCalendar): CalendarItem {
  const link = linkOf(row);
  return {
    id: row.id,
    name: row.name,
    colour: row.colour,
    host: link ? new URL(link).hostname : "",
    lastFetchedAt: row.lastFetchedAt?.toISOString() ?? null,
    error: row.lastError,
  };
}

export function listCalendars(): CalendarItem[] {
  return rows().map(toItem);
}

function requireCalendar(calendarId: number): ExternalCalendar {
  const row = rows().find((item) => item.id === calendarId);
  if (!row) throw notFound("Unknown calendar.");
  return row;
}

/** A problem with the link or the calendar is the user's to fix, so it becomes a service error. */
function refused(error: unknown): unknown {
  return error instanceof CalendarFetchError ? invalid(error.message) : error;
}

function checkedInput(input: CalendarInput): { name: string; link: string; colour: Tone } {
  const { name, url, colour } = parseInput(calendarInput, input);
  let link: string;
  try {
    link = calendarUrl(url).href;
  } catch (error) {
    throw refused(error);
  }
  const existing = rows();
  if (existing.length >= MAX_CALENDARS) throw invalid(`You can add at most ${MAX_CALENDARS} calendars.`);
  if (existing.some((row) => linkOf(row) === link)) throw invalid("That calendar is already here.");
  const used = (tone: Tone) => existing.filter((row) => row.colour === tone).length;
  return { name, link, colour: colour ?? [...TONES].reverse().reduce((best, tone) => (used(tone) < used(best) ? tone : best)) };
}

function insert({ name, link, colour }: ReturnType<typeof checkedInput>): ExternalCalendar {
  return getDb().insert(externalCalendars).values({ name, colour, encryptedUrl: seal(link, PURPOSE) }).returning().get();
}

/** Adds a calendar without looking at it. The scheduler fetches it within a minute. */
export function addCalendar(input: CalendarInput): CalendarItem {
  return toItem(insert(checkedInput(input)));
}

type Fetch = (link: string) => Promise<string>;

async function load(link: string, fetch: Fetch, now: Date): Promise<CalendarEvent[]> {
  const today = currentDay(now);
  return readCalendar(await fetch(link), addDays(today, -DAYS_BACK), addDays(today, DAYS_AHEAD));
}

function save(calendarId: number, events: CalendarEvent[], now: Date): void {
  getDb().transaction((db) => {
    const { changes } = db
      .update(externalCalendars)
      .set({ lastTriedAt: now, lastFetchedAt: now, lastError: null })
      .where(and(eq(externalCalendars.id, calendarId), notDeleted))
      .run();
    if (changes === 0) return; // Removed while it was being fetched.
    db.delete(externalEvents).where(eq(externalEvents.calendarId, calendarId)).run();
    for (const event of events) db.insert(externalEvents).values({ calendarId, ...event }).run();
  });
}

/** Adds a calendar once it has been read, so a wrong link is refused straight away. */
export async function connectCalendar(input: CalendarInput, fetch: Fetch = fetchCalendar, now = new Date()): Promise<CalendarItem> {
  const { link } = checkedInput(input);
  let events: CalendarEvent[];
  try {
    events = await load(link, fetch, now);
  } catch (error) {
    throw refused(error);
  }
  return getDb().transaction(() => {
    // Checked again: another one can have been added in the meantime.
    const row = insert(checkedInput(input));
    save(row.id, events, now);
    return toItem(requireCalendar(row.id));
  });
}

/** Fetches a calendar again. When that fails its events stay as they were, with the reason next to them. */
export async function refreshCalendar(calendarId: number, fetch: Fetch = fetchCalendar, now = new Date()): Promise<CalendarItem> {
  const row = requireCalendar(calendarId);
  const link = linkOf(row);
  try {
    if (link === null) throw new CalendarFetchError("The link can't be read any more. Remove the calendar and add it again.");
    save(calendarId, await load(link, fetch, now), now);
  } catch (error) {
    if (!(error instanceof CalendarFetchError)) reportError(`[calendars] reading calendar ${calendarId} failed`, error);
    const lastError = error instanceof CalendarFetchError ? error.message : "The calendar couldn't be read.";
    getDb().update(externalCalendars).set({ lastTriedAt: now, lastError }).where(eq(externalCalendars.id, calendarId)).run();
  }
  return toItem(requireCalendar(calendarId));
}

/** Run by the scheduler: every calendar that hasn't been tried for half an hour, one after the other. */
export async function refreshDueCalendars(now = new Date(), fetch: Fetch = fetchCalendar): Promise<void> {
  for (const { id, lastTriedAt } of rows()) {
    if (lastTriedAt && now.getTime() - lastTriedAt.getTime() < REFRESH_MS) continue;
    await refreshCalendar(id, fetch, now).catch((error) => reportError(`[calendars] calendar ${id} failed`, error));
  }
}

export function updateCalendar(calendarId: number, patch: CalendarPatch): CalendarItem {
  requireCalendar(calendarId);
  const values = parseInput(calendarPatch, patch);
  if (Object.keys(values).length > 0) getDb().update(externalCalendars).set(values).where(eq(externalCalendars.id, calendarId)).run();
  return toItem(requireCalendar(calendarId));
}

/** Forgets the link and the events. Only the calendar's name stays in the database. */
export function removeCalendar(calendarId: number): CalendarItem {
  const item = toItem(requireCalendar(calendarId));
  getDb().transaction((db) => {
    db.delete(externalEvents).where(eq(externalEvents.calendarId, calendarId)).run();
    db.update(externalCalendars).set({ deletedAt: new Date(), encryptedUrl: "" }).where(eq(externalCalendars.id, calendarId)).run();
  });
  return item;
}

/** What's in the calendars from one day to another, both included. All-day events come first. */
export function eventsBetween(from: string, to: string): EventOnDay[] {
  if (to < from) throw invalid("The last day is before the first.");
  const found = getDb()
    .select({ event: externalEvents, calendar: externalCalendars.name, colour: externalCalendars.colour })
    .from(externalEvents)
    .innerJoin(externalCalendars, eq(externalCalendars.id, externalEvents.calendarId))
    .where(and(notDeleted, lte(externalEvents.date, to), gte(externalEvents.endDate, from)))
    .orderBy(asc(externalEvents.id))
    .all();
  const days: EventOnDay[] = [];
  for (const { event, calendar, colour } of found) {
    const last = event.endDate < to ? event.endDate : to;
    for (let date = event.date > from ? event.date : from; date <= last; date = addDays(date, 1)) {
      days.push({
        calendarId: event.calendarId,
        calendar,
        colour,
        title: event.title,
        location: event.location,
        date,
        start: date === event.date ? event.start : null,
        end: date === event.endDate ? event.end : null,
      });
    }
  }
  return days.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title));
}
