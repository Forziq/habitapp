import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { classLinks, classSeries, linkClasses, type ClassLink } from "@/db/schema";
import { seenOf, settle, type Seen } from "@/lib/class-changes";
import { describeEvent, findWeekOnes, followLink, groupEvents, isEdited, linkWeeks, matchClasses, upcoming, type At, type LinkClass, type LinkEvent } from "@/lib/class-link";
import { addDays, startOfWeek } from "@/lib/day";
import { CalendarFetchError, calendarUrl, fetchCalendar } from "@/server/calendar-fetch";
import { readEvents } from "@/server/calendar-read";
import { seal, unseal } from "@/server/secret-box";
import { MAX_IMPORT, listSeries, type ClassItem, type TimetablePreview } from "./classes";
import { invalid, notFound, parseInput } from "./errors";
import { WEEKS_AHEAD, changeSegment, dublinNow, insertLinked, isLive, linkValue, segmentsOf, setSegment, setWeeks, splitOff, valuesOf } from "./linked-classes";
import { reportError } from "@/server/report-error";

// The timetable follows the college's calendar link: read every half hour, compared with what it
// said before, and what changed is carried over to the classes that are still to come.

const REFRESH_MS = 30 * 60_000;
/** How far back the first fetch looks, so that week 1 is the first week of term. */
const WEEKS_BACK = 26;
const PURPOSE = "timetable link";
const NO_CLASSES = "There are no classes to come in that calendar.";
const FOUND_EMPTY = "The link has no classes to come any more. Yours are still here.";

export type LinkStatus = {
  /** The site it comes from. The rest of the link is secret. */
  host: string;
  lastFetchedAt: string | null;
  error: string | null;
  /** The link had classes to come and suddenly has none. They stay until that's confirmed. */
  foundEmpty: boolean;
  /** Weekly classes in the timetable that follow the link. */
  classes: number;
  /** Events that can't be a weekly class, such as whole days. */
  skipped: number;
};

export const linkInput = z.object({
  url: z.string().trim().min(1, "Paste the link of your timetable.").max(2000).describe("The timetable's private calendar link (https or webcal). It's stored encrypted and never shown again."),
});

type Fetch = (link: string) => Promise<string>;
type Read = { classes: LinkClass[]; skipped: number; /** As the college numbers its weeks, if it does. */ weekOnes: string[] };

function currentLink(): ClassLink | undefined {
  return getDb().select().from(classLinks).where(isNull(classLinks.deletedAt)).get();
}

function requireLink(): ClassLink {
  const link = currentLink();
  if (!link) throw notFound("Your timetable doesn't follow a link.");
  return link;
}

const addressOf = (link: ClassLink) => unseal(link.encryptedUrl, PURPOSE);
const rowsOf = (linkId: number) => getDb().select().from(linkClasses).where(eq(linkClasses.linkId, linkId)).orderBy(asc(linkClasses.id)).all().map((row) => ({ ...row, value: linkValue(row.value) }));

export function linkStatus(now = new Date()): LinkStatus | null {
  const link = currentLink();
  if (!link) return null;
  const address = addressOf(link);
  const at = dublinNow(now);
  return {
    host: address ? new URL(address).hostname : "",
    lastFetchedAt: link.lastFetchedAt?.toISOString() ?? null,
    error: link.lastError,
    foundEmpty: link.foundEmpty,
    classes: rowsOf(link.id).filter((row) => isLive(segmentsOf(row.id, at))).length,
    skipped: link.skipped,
  };
}

/** A problem with the link is the user's to fix, so it becomes a service error. */
function refused(error: unknown): unknown {
  return error instanceof CalendarFetchError ? invalid(error.message) : error;
}

function checkedAddress(url: string): string {
  if (currentLink()) throw invalid("Your timetable follows a link already. Disconnect it first.");
  try {
    return calendarUrl(parseInput(linkInput, { url }).url).href;
  } catch (error) {
    throw refused(error);
  }
}

/** Downloads the link and makes weekly classes of its events. */
async function read(address: string, fetch: Fetch, now: Date): Promise<Read> {
  const { date } = dublinNow(now);
  const thisWeek = startOfWeek(date);
  const found = await readEvents(await fetch(address), addDays(thisWeek, -7 * WEEKS_BACK), addDays(thisWeek, 7 * WEEKS_AHEAD + 6));
  const events: LinkEvent[] = [];
  for (const { uid, date: day, endDate, start, end, ...text } of found) {
    if (start === null || end === null || day !== endDate || end <= start) continue;
    events.push({ uid, date: day, start, end, ...describeEvent(text) });
  }
  const classes = groupEvents(events);
  if (classes.length > MAX_IMPORT) throw new CalendarFetchError(`That calendar has more than ${MAX_IMPORT} different classes. Is it your own timetable?`);
  return { classes, skipped: found.length - events.length, weekOnes: findWeekOnes(found) };
}

/** A class that's in the timetable already, under the name the user gave it. */
function isSame(item: ClassItem, found: LinkClass, today: string): boolean {
  const text = (value: string) => value.toLowerCase().replace(/\s+/g, "");
  return (
    !item.linked &&
    item.weekday === found.weekday &&
    item.start === found.start &&
    (item.kind === found.kind || found.kind === "other") &&
    (text(item.title) === text(found.title) || (found.moduleCode !== "" && text(item.moduleCode) === text(found.moduleCode))) &&
    (item.validUntil === null || item.validUntil >= today)
  );
}

/** The classes of a link that aren't over, and the weeks to count from. */
function toImport({ classes, weekOnes }: Read, at: At): { classes: LinkClass[]; weekOnes: string[] } {
  const current = classes.filter((item) => upcoming(item, at).weeks.length > 0);
  if (current.length === 0) throw invalid(NO_CLASSES);
  const known = listSeries().find((item) => current.some((found) => isSame(item, found, at.date)));
  return { classes: current, weekOnes: weekOnes.length > 0 ? weekOnes : [known?.weekOne ?? current.map((item) => item.weeks[0]).sort()[0]] };
}

/** What connecting a link would add, without doing it. */
export async function previewLink(url: string, fetch: Fetch = fetchCalendar, now = new Date()): Promise<TimetablePreview & { skipped: number }> {
  const address = checkedAddress(url);
  let found: Read;
  try {
    found = await read(address, fetch, now);
  } catch (error) {
    throw refused(error);
  }
  const at = dublinNow(now);
  const { classes, weekOnes } = toImport(found, at);
  const known: Pick<ClassItem, "moduleCode" | "title" | "colour">[] = listSeries();
  const existing = listSeries();
  return {
    error: null,
    skipped: found.skipped,
    rows: classes.map((item) => {
      const value = valuesOf(item, weekOnes, known);
      known.push(value);
      return { name: [item.moduleCode, item.title].filter(Boolean).join(" "), value, error: null, duplicate: existing.some((one) => isSame(one, item, at.date)) };
    }),
  };
}

const insertLink = (address: string) => getDb().insert(classLinks).values({ encryptedUrl: seal(address, PURPOSE) }).returning().get();

/** The first fetch: everything is new, so there's nothing to review. */
function importAll(link: ClassLink, found: Read, now: Date): void {
  const db = getDb();
  const at = dublinNow(now);
  const { classes, weekOnes } = toImport(found, at);
  for (const item of classes) {
    const own = listSeries().filter((one) => isSame(one, item, at.date));
    const { id } = db.insert(linkClasses).values({ linkId: link.id, value: upcoming(item, at), seen: seenOf(upcoming(item, at)) }).returning().get();
    // A class that's here already stays as the user has it, and follows the link from now on.
    for (const one of own) db.update(classSeries).set({ linkClassId: id }).where(eq(classSeries.id, one.id)).run();
    if (own.length === 0) insertLinked(item, id, weekOnes);
  }
  saved(link, found, now, weekOnes);
}

function saved(link: ClassLink, { skipped }: Pick<Read, "skipped">, now: Date, weekOnes: string[]): void {
  getDb().update(classLinks).set({ weekOnes, skipped, lastTriedAt: now, lastFetchedAt: now, lastError: null, foundEmpty: false }).where(eq(classLinks.id, link.id)).run();
}

/** Follows a link once it has been read, so a wrong one is refused straight away. */
export async function connectLink(url: string, fetch: Fetch = fetchCalendar, now = new Date()): Promise<LinkStatus> {
  const address = checkedAddress(url);
  let found: Read;
  try {
    found = await read(address, fetch, now);
  } catch (error) {
    throw refused(error);
  }
  return getDb().transaction(() => {
    checkedAddress(url); // Another one can have been added in the meantime.
    importAll(insertLink(address), found, now);
    return linkStatus(now)!;
  });
}

/** Follows a link without looking at it. The scheduler reads it within a minute. */
export function addLink(url: string): LinkStatus {
  insertLink(checkedAddress(url));
  return linkStatus()!;
}

/** Carries one class of the link over to the timetable, except where the user changed it. */
function follow(linkClassId: number, before: LinkClass, after: LinkClass, seen: Seen, weekOnes: string[], at: At): void {
  const segments = segmentsOf(linkClassId, at);
  const parts = segments.map(({ app }) => app).filter((app) => app.weeks.length > 0);
  getDb().update(linkClasses).set({ value: after, seen: settle(seen, before, after, parts, at) }).where(eq(linkClasses.id, linkClassId)).run();

  if (parts.length === 0) {
    // Gone from the timetable: the user took it off, unless the link had nothing to come either.
    if (before.weeks.length === 0) setWeeks(linkClassId, linkWeeks(after), after, weekOnes, at);
    return;
  }
  const gone = after.weeks.length === 0;
  const edited = parts.some((app) => isEdited(before, app));
  const options = { currentWeek: startOfWeek(at.date), gone, edited };
  for (const segment of segments) {
    const { texts, weeks } = followLink(before, after, segment.app, { ...options, owns: segment.owns });
    if (segment.app.weeks.length > 0 || Object.keys(weeks).length > 0) setSegment(segment, texts, weeks, at);
  }
}

const NOTHING = { weeks: [], oneOffs: {} };

function sync(link: ClassLink, found: Read, now: Date): void {
  const db = getDb();
  const at = dublinNow(now);
  // A new college year has its own week 1.
  const weekOnes = [...new Set([...link.weekOnes, ...found.weekOnes])].sort();
  const rows = rowsOf(link.id);
  const old = rows.map((row) => upcoming(row.value, at));
  const fresh = found.classes.map((item) => upcoming(item, at)).filter((item) => item.weeks.length > 0);
  if (fresh.length === 0 && old.some((item) => item.weeks.length > 0)) throw new CalendarFetchError(FOUND_EMPTY);

  const seen = rows.map((row) => row.seen);
  const matches = matchClasses(old, fresh);
  // Parts come first, while the class still has all its weeks.
  for (const { old: index, before, after } of matches.filter((match) => match.split)) {
    const own = Object.entries(seen[index!].weeks).filter(([week]) => before!.weeks.includes(week));
    const part: Seen = { ...seen[index!], weeks: Object.fromEntries(own) };
    seen[index!] = { ...seen[index!], weeks: Object.fromEntries(Object.entries(seen[index!].weeks).filter(([week]) => !before!.weeks.includes(week))) };
    const { id } = db.insert(linkClasses).values({ linkId: link.id, value: before!, seen: part }).returning().get();
    splitOff(rows[index!].id, id, before!.weeks, at);
    follow(id, before!, after!, part, weekOnes, at);
  }
  for (const { old: index, split, before, after } of matches) {
    if (split) continue;
    if (index === null) {
      const nothing = { ...after!, ...NOTHING };
      const { id } = db.insert(linkClasses).values({ linkId: link.id, value: nothing, seen: seenOf(nothing) }).returning().get();
      follow(id, nothing, after!, seenOf(nothing), weekOnes, at);
    } else {
      follow(rows[index].id, before!, after ?? { ...before!, ...NOTHING }, seen[index], weekOnes, at);
    }
  }
  saved(link, found, now, weekOnes);
}

/** Reads the link again. When that fails the classes stay as they were, with the reason next to them. */
export async function refreshLink(fetch: Fetch = fetchCalendar, now = new Date()): Promise<LinkStatus> {
  const link = requireLink();
  const address = addressOf(link);
  try {
    if (address === null) throw new CalendarFetchError("The link can't be read any more. Disconnect it and connect it again.");
    const found = await read(address, fetch, now);
    getDb().transaction(() => {
      // Read again: it can have been disconnected or fetched in the meantime.
      const latest = currentLink();
      if (latest?.id !== link.id) return;
      if (latest.lastFetchedAt === null) importAll(latest, found, now);
      else sync(latest, found, now);
    });
  } catch (error) {
    const known = error instanceof CalendarFetchError || (error instanceof Error && error.message === NO_CLASSES);
    if (!known) reportError("[timetable] reading the link failed", error);
    const lastError = known ? error.message : "The timetable couldn't be read.";
    getDb().update(classLinks).set({ lastTriedAt: now, lastError, foundEmpty: lastError === FOUND_EMPTY }).where(and(eq(classLinks.id, link.id), isNull(classLinks.deletedAt))).run();
  }
  const status = linkStatus(now);
  if (!status) throw notFound("Your timetable doesn't follow a link any more.");
  return status;
}

/** Run by the scheduler: reads the link if that hasn't been tried for half an hour. */
export async function refreshDueLink(now = new Date(), fetch: Fetch = fetchCalendar): Promise<void> {
  const link = currentLink();
  if (!link || (link.lastTriedAt && now.getTime() - link.lastTriedAt.getTime() < REFRESH_MS)) return;
  await refreshLink(fetch, now);
}

/** Has the scheduler read the link within a minute. */
export function askForRefresh(): LinkStatus {
  const link = requireLink();
  getDb().update(classLinks).set({ lastTriedAt: null }).where(eq(classLinks.id, link.id)).run();
  return linkStatus()!;
}

/** Takes the link's classes off the timetable from now on. */
function clearClasses(link: ClassLink, now: Date): void {
  const at = dublinNow(now);
  for (const { id } of rowsOf(link.id)) {
    for (const segment of segmentsOf(id, at)) changeSegment(segment, { weeks: [] }, at);
  }
}

/** The answer to an empty link: the classes are over. The link is still followed, for the next ones. */
export function acceptEmptyLink(now = new Date()): LinkStatus {
  const link = requireLink();
  if (!link.foundEmpty) throw invalid("The link isn't empty any more.");
  return getDb().transaction((db) => {
    clearClasses(link, now);
    for (const { id, value } of rowsOf(link.id)) db.update(linkClasses).set({ value: { ...value, ...NOTHING }, seen: seenOf({ ...value, ...NOTHING }) }).where(eq(linkClasses.id, id)).run();
    db.update(classLinks).set({ foundEmpty: false, lastError: null }).where(eq(classLinks.id, link.id)).run();
    return linkStatus(now)!;
  });
}

/** Forgets the link. Its classes stay as ordinary ones, or go from now on; weeks that have been stay either way. */
export function disconnectLink(keepClasses: boolean, now = new Date()): LinkStatus {
  const link = requireLink();
  const status = linkStatus(now)!;
  getDb().transaction((db) => {
    if (!keepClasses) clearClasses(link, now);
    for (const { id } of rowsOf(link.id)) db.update(classSeries).set({ linkClassId: null }).where(eq(classSeries.linkClassId, id)).run();
    db.update(classLinks).set({ deletedAt: now, encryptedUrl: "" }).where(eq(classLinks.id, link.id)).run();
  });
  return status;
}
