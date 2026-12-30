import { and, asc, eq, gte, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { classExceptions, classSeries, type ClassSeries } from "@/db/schema";
import {
  CLASS_KINDS,
  MAX_WEEK,
  TONES,
  WEEKDAYS,
  WEEK_RULES,
  classOn,
  dateInWeek,
  expandClasses,
  nextWeekday,
  runsOn,
  type ClassException,
  type ClassKind,
  type ClassSchedule,
  type ClassStatus,
  type Occurrence,
  type Tone,
} from "@/lib/classes";
import { addDays, startOfWeek } from "@/lib/day";
import { parseTimetable } from "@/lib/timetable";
import { ServiceError, invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { calendarDate, defined, timeOfDay } from "./validation";

export const MAX_IMPORT = 100;
/** How far ahead the next class is looked for, e.g. over the summer. */
const NEXT_CLASS_DAYS = 120;

/** A class as it repeats. */
export type ClassItem = ClassSchedule & {
  moduleCode: string;
  title: string;
  kind: ClassKind;
  /** Empty if it isn't known. */
  lecturer: string;
  colour: Tone;
  /** It follows the timetable link. */
  linked: boolean;
};

/** A class on one day. */
export type ClassOnDay = {
  classId: number;
  moduleCode: string;
  title: string;
  kind: ClassKind;
  lecturer: string;
  colour: Tone;
  /** The day the timetable says. Names this week's class when changing it. */
  plannedDate: string;
  /** The day it's really on. */
  date: string;
  start: string;
  end: string;
  room: string;
  week: number;
  status: ClassStatus;
};

const classFields = z.object({
  title: z.string().trim().min(1, "Give the class a title.").max(100).describe("For example: Databases 2."),
  moduleCode: z.string().trim().max(20, "Use at most 20 characters for the module code.").describe("For example: COMP2007. Empty if there is none."),
  kind: z.enum(CLASS_KINDS, "Use lecture, lab, tutorial or other."),
  room: z.string().trim().max(60, "Use at most 60 characters for the room."),
  lecturer: z.string().trim().max(80, "Use at most 80 characters for the lecturer.").describe("The lecturer's name, or several. Empty if it isn't known."),
  weekday: z.enum(WEEKDAYS, "Use a day from monday to sunday."),
  start: timeOfDay.describe("HH:MM in Dublin time."),
  end: timeOfDay.describe("HH:MM, after start."),
  validFrom: calendarDate.describe("The first day it can be on, YYYY-MM-DD. Today if left out."),
  validUntil: calendarDate.nullable().describe("The last day it can be on, YYYY-MM-DD. null for no end."),
  weekOne: calendarDate.describe("Any day of teaching week 1, for odd, even and numbered weeks. validFrom if left out."),
  weekRule: z.enum(WEEK_RULES).describe("all, odd or even weeks, or custom for the week numbers in weeks."),
  weeks: z
    .array(z.number().int().min(1).max(MAX_WEEK), "Use week numbers such as 1-6, 8-13.")
    .max(MAX_WEEK)
    .describe("Week numbers for the custom rule, e.g. [1,2,3,5]. Giving them sets weekRule to custom."),
  excludedDates: z.array(calendarDate).max(60).describe("Days without this class, e.g. bank holidays and reading week."),
  colour: z.enum(TONES, `Use one of ${TONES.join(", ")}.`).describe("Chosen per module if left out."),
});
export const classCreateInput = classFields.partial().required({ title: true, weekday: true, start: true, end: true });

/** The first day isn't here: it follows from the date an edit starts on. */
export const classPatch = classFields.omit({ validFrom: true }).partial();

export const classEditScope = z.enum(["this_week", "from_date"]);
export type ClassEditScope = z.infer<typeof classEditScope>;

export const timetableInput = z.object({
  validFrom: classFields.shape.validFrom.optional(),
  validUntil: classFields.shape.validUntil.optional(),
  weekOne: classFields.shape.weekOne.optional(),
  excludedDates: classFields.shape.excludedDates.optional(),
  classes: z.array(classCreateInput.strict()).min(1, "There are no classes in it.").max(MAX_IMPORT, `Import at most ${MAX_IMPORT} classes at once.`),
});

export type ClassInput = z.input<typeof classCreateInput>;
export type ClassPatch = z.input<typeof classPatch> & {
  /** This week only: the day it moves to. */
  newDate?: string;
};
export type TimetableInput = z.input<typeof timetableInput>;
export type ClassValues = Omit<ClassItem, "id" | "linked">;

/** One row of an import, checked. */
export type TimetablePreview = {
  rows: { name: string; value: ClassValues | null; error: string | null; duplicate: boolean }[];
  /** What's wrong with the text as a whole. */
  error: string | null;
};

const notDeleted = isNull(classSeries.deletedAt);

export function toItem({ createdAt, updatedAt, deletedAt, linkClassId, ...item }: ClassSeries): ClassItem {
  void [createdAt, updatedAt, deletedAt];
  return { ...item, linked: linkClassId !== null };
}

/** Every class, also ones that have ended, in the order of the week. */
export function listSeries(): ClassItem[] {
  return getDb()
    .select()
    .from(classSeries)
    .where(notDeleted)
    .orderBy(asc(classSeries.start), asc(classSeries.id))
    .all()
    .map(toItem)
    .sort((a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday));
}

/** The modules an assignment can be for: each class's code, or its title when it has none. */
export function classModules(): { key: string; label: string }[] {
  const modules = new Map<string, string>();
  for (const { moduleCode, title } of listSeries()) {
    const key = moduleCode || title;
    if (!modules.has(key)) modules.set(key, moduleCode ? `${moduleCode} ${title}` : title);
  }
  return [...modules].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label));
}

function requireClass(classId: number): ClassItem {
  const row = getDb().select().from(classSeries).where(and(eq(classSeries.id, classId), notDeleted)).get();
  if (!row) throw notFound("Unknown class.");
  return toItem(row);
}

export function exceptionsOf(classId?: number): (ClassException & { updatedAt: Date })[] {
  return getDb()
    .select()
    .from(classExceptions)
    .where(classId === undefined ? undefined : eq(classExceptions.seriesId, classId))
    .all();
}

function toDay({ series, ...rest }: Occurrence<ClassItem>): ClassOnDay {
  const { id: classId, moduleCode, title, kind, lecturer, colour } = series;
  return { classId, moduleCode, title, kind, lecturer, colour, ...rest };
}

/** The classes from one day to another, both included, cancelled ones too. */
export function classesBetween(from: string, to: string): ClassOnDay[] {
  if (to < from) throw invalid("The last day is before the first.");
  return expandClasses(listSeries(), exceptionsOf(), from, to).map(toDay);
}

/** The first class after `date` that isn't cancelled. */
export function nextClass(date: string): ClassOnDay | null {
  return classesBetween(addDays(date, 1), addDays(date, NEXT_CLASS_DAYS)).find((one) => one.status !== "cancelled") ?? null;
}

/** When a day's first class starts, HH:MM. */
export function firstClassOn(date: string): string | null {
  return classesBetween(date, date).find((one) => one.status !== "cancelled")?.start ?? null;
}

/** The classes for the calendar feed, each with when it last changed. */
export function classesForFeed(from: string, to: string): (ClassOnDay & { updatedAt: Date })[] {
  const changed = new Map(getDb().select({ id: classSeries.id, at: classSeries.updatedAt }).from(classSeries).all().map((row) => [row.id, row.at]));
  const exceptions = new Map(exceptionsOf().map((e) => [`${e.seriesId} ${e.date}`, e.updatedAt]));
  return classesBetween(from, to)
    .filter((one) => one.status !== "cancelled")
    .map((one) => {
      const seriesAt = changed.get(one.classId)!;
      const ownAt = exceptions.get(`${one.classId} ${one.plannedDate}`);
      return { ...one, updatedAt: ownAt && ownAt > seriesAt ? ownAt : seriesAt };
    });
}

/** Classes of one module share a colour; a new module gets the one used least. */
export function pickColour(moduleCode: string, title: string, existing: Pick<ClassItem, "moduleCode" | "title" | "colour">[]): Tone {
  const same = existing.find((item) => (moduleCode ? item.moduleCode.toLowerCase() === moduleCode.toLowerCase() : item.title.toLowerCase() === title.toLowerCase()));
  if (same) return same.colour;
  const modules = new Map(existing.map((item) => [(item.moduleCode || item.title).toLowerCase(), item.colour]));
  const used = (tone: Tone) => [...modules.values()].filter((colour) => colour === tone).length;
  return TONES.reduce((best, tone) => (used(tone) < used(best) ? tone : best));
}

function checked<T extends Omit<ClassValues, "colour">>(values: T): T {
  if (values.end <= values.start) throw invalid("The class has to end after it starts.");
  if (values.validUntil !== null && values.validUntil < values.validFrom) throw invalid("The last day is before the first.");
  if (values.weekRule === "custom" && values.weeks.length === 0) throw invalid("Say which weeks it's on, such as 1-6, 8-13.");
  return values;
}

function complete(input: z.output<typeof classCreateInput>, existing: Pick<ClassItem, "moduleCode" | "title" | "colour">[]): ClassValues {
  const given = defined(input);
  const validFrom = given.validFrom ?? currentDay();
  const moduleCode = given.moduleCode ?? "";
  return checked({
    kind: "lecture",
    lecturer: "",
    room: "",
    validUntil: null,
    weekOne: validFrom,
    excludedDates: [],
    colour: pickColour(moduleCode, given.title, existing),
    ...given,
    moduleCode,
    validFrom,
    ...weekValues(given, "all"),
  });
}

/** Week numbers on their own mean the custom rule; any other rule has none. */
function weekValues({ weekRule, weeks }: { weekRule?: ClassItem["weekRule"]; weeks?: number[] }, fallback: ClassItem["weekRule"]) {
  const rule = weekRule ?? (weeks && weeks.length > 0 ? "custom" : fallback);
  return { weekRule: rule, weeks: rule === "custom" ? [...new Set(weeks)].sort((a, b) => a - b) : [] };
}

/** `linkClassId`: what it follows in the timetable link, if anything. */
export function insertClass(values: ClassValues, linkClassId: number | null = null): ClassItem {
  return toItem(getDb().insert(classSeries).values({ ...values, linkClassId }).returning().get());
}

export function createClass(input: ClassInput): ClassItem {
  return insertClass(complete(parseInput(classCreateInput, input), listSeries()));
}

/** The planned day of the class in the week of `date`. */
function plannedInWeek(item: ClassItem, date: string): string {
  const planned = dateInWeek(date, item.weekday);
  if (!runsOn(item, planned)) throw invalid(`${item.title} isn't on in the week of ${startOfWeek(date)}.`);
  return planned;
}

/** The planned day an edit from `date` on starts with. */
function plannedFrom(item: ClassItem, date: string): string {
  const planned = nextWeekday(date, item.weekday);
  if (item.validUntil !== null && planned > item.validUntil) throw invalid(`${item.title} has ended by ${date}.`);
  return planned;
}

/** Whether the class has been on before a date. Then changes from that date on need a new one. */
export function ranBefore(item: ClassItem, date: string): boolean {
  for (let day = nextWeekday(item.validFrom, item.weekday); day < date; day = addDays(day, 7)) if (runsOn(item, day)) return true;
  return false;
}

/**
 * Changes a class for one week, or from a date on. The second ends the class the day before and
 * starts a new one, so earlier weeks stay as they were. A new colour alone applies to all of it.
 */
export function editClass(classId: number, scope: ClassEditScope, date: string, { newDate, ...input }: ClassPatch): ClassItem {
  const patch = defined(parseInput(classPatch, input));
  const item = requireClass(classId);
  return getDb().transaction(() => (scope === "this_week" ? changeWeek(item, date, patch, newDate) : changeFrom(item, date, patch, newDate)));
}

const WEEK_FIELDS = ["weekday", "start", "end", "room"];

function changeWeek(item: ClassItem, date: string, patch: Partial<z.output<typeof classPatch>>, newDate?: string): ClassItem {
  if (Object.keys(patch).some((key) => !WEEK_FIELDS.includes(key))) throw invalid("For one week only the day, times and room can change.");
  if (newDate !== undefined && patch.weekday) throw invalid("Give either newDate or weekday.");
  const plannedDate = plannedInWeek(item, date);
  const before = exceptionsOf(item.id).find((e) => e.date === plannedDate && e.kind === "moved");
  const day = newDate === undefined ? (patch.weekday ? dateInWeek(date, patch.weekday) : (before?.newDate ?? plannedDate)) : parseInput(calendarDate, newDate);
  const start = patch.start ?? before?.newStart ?? item.start;
  const end = patch.end ?? before?.newEnd ?? item.end;
  const room = patch.room ?? before?.newRoom ?? item.room;
  if (end <= start) throw invalid("The class has to end after it starts.");

  const db = getDb();
  const changes = {
    newDate: day === plannedDate ? null : day,
    newStart: start === item.start ? null : start,
    newEnd: end === item.end ? null : end,
    newRoom: room === item.room ? null : room,
  };
  db.delete(classExceptions).where(and(eq(classExceptions.seriesId, item.id), eq(classExceptions.date, plannedDate))).run();
  if (Object.values(changes).some((value) => value !== null)) {
    db.insert(classExceptions).values({ seriesId: item.id, date: plannedDate, kind: "moved", ...changes }).run();
  } else {
    touch(item.id);
  }
  return item;
}

/** The calendar feed has to notice a week that went back to normal. */
function touch(classId: number): void {
  getDb().update(classSeries).set({ updatedAt: new Date() }).where(eq(classSeries.id, classId)).run();
}

function changeFrom(item: ClassItem, date: string, patch: Partial<z.output<typeof classPatch>>, newDate?: string): ClassItem {
  if (newDate !== undefined) throw invalid("newDate only works for one week. Use weekday to move it from now on.");
  const db = getDb();
  const { colour, ...rest } = patch;
  if (Object.keys(rest).length === 0) {
    if (colour) db.update(classSeries).set({ colour, updatedAt: new Date() }).where(eq(classSeries.id, item.id)).run();
    return requireClass(item.id);
  }

  const planned = plannedFrom(item, date);
  const weekday = patch.weekday ?? item.weekday;
  // A class that moves to an earlier weekday is on that day in the first week already.
  const firstDay = dateInWeek(planned, weekday) < planned ? dateInWeek(planned, weekday) : planned;
  const { id, linked, ...current } = item;
  const weeks = "weekRule" in patch || "weeks" in patch ? weekValues({ weeks: item.weeks, ...patch }, item.weekRule) : {};
  const split = ranBefore(item, planned);
  const values = checked({
    ...current,
    ...patch,
    ...weeks,
    validFrom: split || firstDay < item.validFrom ? firstDay : item.validFrom,
  });

  let result: ClassItem;
  if (split) {
    const { linkClassId } = db.update(classSeries).set({ validUntil: addDays(planned, -1), updatedAt: new Date() }).where(eq(classSeries.id, id)).returning().get();
    result = insertClass(values, linked ? linkClassId : null);
  } else {
    result = toItem(db.update(classSeries).set({ ...values, updatedAt: new Date() }).where(eq(classSeries.id, id)).returning().get());
  }

  // Later weeks that were already cancelled or moved stay so, under the new day.
  const later = db.delete(classExceptions).where(and(eq(classExceptions.seriesId, id), gte(classExceptions.date, planned))).returning().all();
  for (const exception of later) {
    // The edit is the latest word on its own week.
    if (exception.date === planned && exception.kind === "moved") continue;
    db.insert(classExceptions).values({ ...exception, seriesId: result.id, date: dateInWeek(exception.date, weekday) }).run();
  }
  return result;
}

/** Calls off the class in the week of `date`, or puts it back. */
export function cancelClass(classId: number, date: string, cancelled = true): ClassOnDay {
  const item = requireClass(classId);
  const plannedDate = plannedInWeek(item, date);
  getDb().transaction((db) => {
    const own = and(eq(classExceptions.seriesId, classId), eq(classExceptions.date, plannedDate));
    if (cancelled) {
      db.delete(classExceptions).where(own).run();
      db.insert(classExceptions).values({ seriesId: classId, date: plannedDate, kind: "cancelled" }).run();
    } else {
      db.delete(classExceptions).where(and(own, eq(classExceptions.kind, "cancelled"))).run();
      touch(classId);
    }
  });
  return toDay(classOn(item, plannedDate, exceptionsOf(classId).find((e) => e.date === plannedDate)));
}

/** Takes a class off the timetable from a date on. Without a date, or if it was never on before it, entirely. */
export function removeClass(classId: number, from: string | null = null): ClassItem {
  const item = requireClass(classId);
  const now = new Date();
  const planned = from === null ? null : plannedFrom(item, parseInput(calendarDate, from));
  const change = planned !== null && ranBefore(item, planned) ? { validUntil: addDays(planned, -1) } : { deletedAt: now };
  getDb().update(classSeries).set({ ...change, updatedAt: now }).where(eq(classSeries.id, classId)).run();
  return { ...item, ...("validUntil" in change ? change : {}) };
}

const sameClass = (a: ClassValues, b: ClassValues) =>
  a.title.toLowerCase() === b.title.toLowerCase() &&
  a.moduleCode.toLowerCase() === b.moduleCode.toLowerCase() &&
  a.kind === b.kind &&
  a.weekday === b.weekday &&
  a.start === b.start &&
  a.room.toLowerCase() === b.room.toLowerCase() &&
  // Not the same class if one has ended before the other starts.
  (a.validUntil === null || a.validUntil >= b.validFrom) &&
  (b.validUntil === null || b.validUntil >= a.validFrom);

/**
 * Adds a whole timetable, all or nothing. Classes that are in it already are left out, so the
 * same timetable can be imported again after adding to it.
 */
export function importTimetable(input: TimetableInput): { added: ClassItem[]; skipped: string[] } {
  const { classes, ...shared } = parseInput(timetableInput, input);
  return getDb().transaction(() => {
    const known: ClassValues[] = listSeries();
    const added: ClassItem[] = [];
    const skipped: string[] = [];
    for (const one of classes) {
      const values = complete({ ...defined(shared), ...defined(one) }, known);
      if (known.some((item) => sameClass(item, values))) {
        skipped.push(rowName(values));
        continue;
      }
      known.push(values);
      added.push(insertClass(values));
    }
    return { added, skipped };
  });
}

function rowName({ title, moduleCode }: { title?: unknown; moduleCode?: unknown }): string {
  return [moduleCode, title].filter((part) => typeof part === "string" && part !== "").join(" ").slice(0, 120) || "Class without a title";
}

/** Reads pasted JSON or CSV and says what an import would do, without doing it. */
export function previewTimetable(text: string): TimetablePreview {
  const parsed = parseTimetable(text);
  if ("error" in parsed) return { rows: [], error: parsed.error };
  if (parsed.rows.length > MAX_IMPORT) return { rows: [], error: `Import at most ${MAX_IMPORT} classes at once.` };
  const known: ClassValues[] = listSeries();
  return {
    error: null,
    rows: parsed.rows.map((row) => {
      const name = rowName(row);
      const read = classCreateInput.strict().safeParse(row);
      if (!read.success) {
        const [issue] = read.error.issues;
        return { name, value: null, error: issue.path.length ? `${issue.path[0].toString()}: ${issue.message}` : issue.message, duplicate: false };
      }
      try {
        const value = complete(read.data, known);
        const duplicate = known.some((item) => sameClass(item, value));
        if (!duplicate) known.push(value);
        return { name, value, error: null, duplicate };
      } catch (error) {
        if (error instanceof ServiceError) return { name, value: null, error: error.message, duplicate: false };
        throw error;
      }
    }),
  };
}

/** Imports the same text the preview read. */
export function importTimetableText(text: string): { added: number; skipped: number } {
  const { rows, error } = previewTimetable(text);
  if (error) throw invalid(error);
  const wrong = rows.find((row) => row.error !== null);
  if (wrong) throw invalid(`${wrong.name}: ${wrong.error}`);
  const { added, skipped } = importTimetable({ classes: rows.map((row) => row.value!) });
  return { added: added.length, skipped: skipped.length };
}
