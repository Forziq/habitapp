import { and, asc, eq, gte, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { classExceptions, classSeries } from "@/db/schema";
import { appWeeks, asClass, sameWeek, scheduleOf, upcoming, weekOneFor, TEXTS, type AppClass, type AppWeeks, type At, type ClassVersion, type LinkClass, type OneOff, type Texts } from "@/lib/class-link";
import { dateInWeek, runsOn } from "@/lib/classes";
import { addDays, dublinParts, startOfWeek } from "@/lib/day";
import { exceptionsOf, insertClass, listSeries, pickColour, ranBefore, toItem, type ClassItem, type ClassValues } from "./classes";

// Reads and changes the classes that follow the timetable link. Changes only ever touch what's
// still to come: a class that has been on ends, and a new one takes over, as with "From now on".

/** How far ahead the link is read and compared. */
export const WEEKS_AHEAD = 53;

/** What the link last said. Links connected before the app kept lecturers have none noted. */
export const linkValue = (value: LinkClass): LinkClass => ({ ...value, lecturer: value.lecturer ?? "" });

/** One class in the timetable, with the weeks it still has and the ones it answers for. */
export type Segment = { item: ClassItem; app: AppClass; owns: (week: string) => boolean };

export function dublinNow(now: Date): At {
  const { date, hour, minute } = dublinParts(now);
  return { date, time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

function appClass(item: ClassItem, at: At): AppClass {
  const { moduleCode, title, kind, lecturer, weekday, start, end, room } = item;
  const weeks: string[] = [];
  const first = startOfWeek(at.date);
  for (let i = 0; i <= WEEKS_AHEAD; i++) {
    const week = addDays(first, i * 7);
    if (runsOn(item, dateInWeek(week, weekday))) weeks.push(week);
  }
  const oneOffs: AppClass["oneOffs"] = {};
  for (const { date, kind: change, newDate, newStart, newEnd, newRoom } of exceptionsOf(item.id)) {
    oneOffs[startOfWeek(date)] = change === "cancelled" ? "off" : { newDate, newStart, newEnd, newRoom };
  }
  return upcoming({ moduleCode, title, kind, lecturer, weekday, start, end, room, weeks, oneOffs }, at);
}

/** The classes that follow one of the link's, in order. "From now on" makes several, one after another. */
export function segmentsOf(linkClassId: number, at: At): Segment[] {
  const items = getDb()
    .select()
    .from(classSeries)
    .where(and(eq(classSeries.linkClassId, linkClassId), isNull(classSeries.deletedAt)))
    .orderBy(asc(classSeries.validFrom), asc(classSeries.id))
    .all()
    .map(toItem);
  return items.map((item, i) => {
    const from = startOfWeek(item.validFrom);
    const next = items[i + 1] && startOfWeek(items[i + 1].validFrom);
    return { item, app: appClass(item, at), owns: (week) => (i === 0 || week >= from) && (next === undefined || week < next) };
  });
}

export const isLive = (segments: Segment[]) => segments.some(({ app }) => app.weeks.length > 0);

type Change = {
  fields?: Partial<Omit<ClassVersion, "weeks">>;
  /** All the weeks it has from now on. */
  weeks?: string[];
  /** Weeks to change, or to put back to normal with null. */
  oneOffs?: Record<string, OneOff | null>;
};

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);
const earlier = (a: string | null, b: string) => (a !== null && a < b ? a : b);

/** Changes a class from now on. */
export function changeSegment({ item, app }: Segment, { fields = {}, weeks = app.weeks, oneOffs = {} }: Change, at: At): void {
  const db = getDb();
  const updatedAt = new Date();
  const { id, linked, ...current } = item;
  void linked;
  const thisWeek = startOfWeek(at.date);
  // Today's class stays as it was once it has started.
  const started = runsOn(item, at.date) && !app.weeks.includes(thisWeek);
  const cut = started ? addDays(at.date, 1) : at.date;
  const changed = (Object.keys(fields) as (keyof typeof fields)[]).some((key) => fields[key] !== item[key]);
  const newWeeks = !sameList(weeks, app.weeks);
  let target = id;

  if (changed || newWeeks) {
    const split = ranBefore(item, cut);
    const ended = { validUntil: earlier(item.validUntil, addDays(cut, -1)), updatedAt };
    if (weeks.length === 0) {
      db.update(classSeries).set(split ? ended : { deletedAt: updatedAt, updatedAt }).where(eq(classSeries.id, id)).run();
      return;
    }
    const values = { ...current, ...fields };
    const schedule = newWeeks || (values.weekday !== item.weekday && item.validUntil !== null) ? scheduleOf(weeks, values.weekday, item.weekOne) : split ? { validFrom: cut } : {};
    if (split) {
      const { linkClassId } = db.update(classSeries).set(ended).where(eq(classSeries.id, id)).returning().get();
      const next = { ...values, ...schedule };
      // A class of earlier this week that moved to later in it is still the old one's.
      target = insertClass({ ...next, validFrom: next.validFrom > cut ? next.validFrom : cut }, linkClassId).id;
    } else {
      db.update(classSeries).set({ ...values, ...schedule, updatedAt }).where(eq(classSeries.id, id)).run();
    }

    // The weeks that differ go along, to the day the class is on now.
    const later = db.delete(classExceptions).where(and(eq(classExceptions.seriesId, id), gte(classExceptions.date, cut))).returning().all();
    const retimed = values.start !== item.start || values.end !== item.end;
    for (const exception of later) {
      const week = startOfWeek(exception.date);
      if (!weeks.includes(week)) continue;
      // Half a time only made sense next to the old one.
      const timed = retimed && (exception.newStart !== null || exception.newEnd !== null);
      const times = timed ? { newStart: exception.newStart ?? item.start, newEnd: exception.newEnd ?? item.end } : {};
      db.insert(classExceptions).values({ ...exception, ...times, seriesId: target, date: dateInWeek(week, values.weekday) }).run();
    }
  }

  const weekday = fields.weekday ?? item.weekday;
  for (const [week, oneOff] of Object.entries(oneOffs)) {
    if (!weeks.includes(week)) continue;
    const date = dateInWeek(week, weekday);
    db.delete(classExceptions).where(and(eq(classExceptions.seriesId, target), eq(classExceptions.date, date))).run();
    if (oneOff) db.insert(classExceptions).values({ seriesId: target, date, kind: "moved", ...oneOff }).run();
    db.update(classSeries).set({ updatedAt }).where(eq(classSeries.id, target)).run();
  }
}

/** What a class from the link looks like in the timetable. */
export function valuesOf({ weeks, ...item }: ClassVersion, weekOnes: string[], existing: Pick<ClassItem, "moduleCode" | "title" | "colour">[]): ClassValues {
  const { moduleCode, title, kind, lecturer, weekday, start, end, room } = item;
  return { moduleCode, title, kind, lecturer, weekday, start, end, room, ...scheduleOf(weeks, weekday, weekOneFor(weekOnes, weeks[0])), colour: pickColour(moduleCode, title, existing) };
}

export function insertLinked(item: ClassVersion & { oneOffs: Record<string, OneOff | null> }, linkClassId: number, weekOnes: string[]): void {
  // A class that comes back keeps its colour.
  const before = getDb().select().from(classSeries).where(eq(classSeries.linkClassId, linkClassId)).all().at(-1);
  const values = valuesOf(item, weekOnes, listSeries());
  const { id } = insertClass(before ? { ...values, colour: before.colour } : values, linkClassId);
  for (const [week, oneOff] of Object.entries(item.oneOffs)) {
    if (oneOff) getDb().insert(classExceptions).values({ seriesId: id, date: dateInWeek(week, item.weekday), kind: "moved", ...oneOff }).run();
  }
}

/** Takes some weeks of a class apart, so they can follow another one of the link's. Nothing on screen changes. */
export function splitOff(from: number, to: number, weeks: string[], at: At): void {
  for (const segment of segmentsOf(from, at)) {
    const { item, app } = segment;
    const own = app.weeks.filter((week) => weeks.includes(week));
    if (own.length === 0) continue;
    const exceptions = exceptionsOf(item.id).filter(({ date }) => own.includes(startOfWeek(date)));
    const { id, linked, ...current } = item;
    void [id, linked];
    const part = insertClass({ ...current, ...scheduleOf(own, item.weekday, item.weekOne) }, to);
    changeSegment(segment, { weeks: app.weeks.filter((week) => !own.includes(week)) }, at);
    for (const { date, kind, newDate, newStart, newEnd, newRoom } of exceptions) {
      getDb().insert(classExceptions).values({ seriesId: part.id, date, kind, newDate, newStart, newEnd, newRoom }).run();
    }
  }
}

/** Gives one part of a class other texts and weeks from now on. */
export function setSegment(segment: Segment, texts: Partial<Texts>, weeks: AppWeeks, at: At): void {
  const { app } = segment;
  const now = appWeeks(app);
  const list = Object.keys(weeks).sort();
  const same = (week: string) => {
    const [a, b] = [now[week], weeks[week]];
    return a === b || (a !== undefined && a !== "off" && b !== "off" && sameWeek(a, b));
  };
  const unchanged = list.length === app.weeks.length && list.every(same);
  if (unchanged) return changeSegment(segment, { fields: texts }, at);
  const { weekday, start, end, room, oneOffs } = asClass(app, weeks, app);
  changeSegment(segment, { fields: { ...texts, weekday, start, end, room }, weeks: list, oneOffs }, at);
}

/**
 * Sets how a class is in some weeks, null for off. Weeks it doesn't have go to the part they fall in.
 * A class that's gone from the timetable comes back with them.
 */
export function setWeeks(linkClassId: number, changes: AppWeeks | Record<string, AppWeeks[string] | null>, texts: Texts, weekOnes: string[], at: At): void {
  const segments = segmentsOf(linkClassId, at);
  if (!isLive(segments)) {
    const weeks = Object.fromEntries(Object.entries(changes).filter(([, one]) => one !== null)) as AppWeeks;
    // A new class, also if an old one has ended: it can be another college year by now.
    if (Object.keys(weeks).length > 0) insertLinked(asClass(texts, weeks), linkClassId, weekOnes);
    return;
  }
  const holds = (week: string) => segments.some(({ app }) => app.weeks.includes(week));
  for (const segment of segments) {
    const weeks = appWeeks(segment.app);
    for (const [week, one] of Object.entries(changes)) {
      if (!(week in weeks) && (holds(week) || !segment.owns(week))) continue;
      if (one === null) delete weeks[week];
      else weeks[week] = one;
    }
    setSegment(segment, {}, weeks, at);
  }
}

/** Replaces texts of a class, in the parts that have the value given by `from`, or in all of them. */
export function setTexts(linkClassId: number, names: readonly (typeof TEXTS)[number][], to: Texts, from: Texts | null, at: At): void {
  for (const segment of segmentsOf(linkClassId, at)) {
    const own = names.filter((name) => from === null || segment.app[name] === from[name]);
    if (segment.app.weeks.length > 0) changeSegment(segment, { fields: Object.fromEntries(own.map((name) => [name, to[name]])) }, at);
  }
}
