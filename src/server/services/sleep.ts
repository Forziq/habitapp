// Sleep (§5): a wake-up time per morning, the bedtime alarm and its log.
import { and, asc, between, desc, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { alarmLogs, healthDays, settings, wakeTimes } from "@/db/schema";
import { addDays, dayFor, daysBetween, dublinInstant, dublinParts, startOfWeek } from "@/lib/day";
import { CYCLE_MINUTES, SLEEP_DEFAULTS, bedtime, estimatedSleep, nextAt, nextWake, type AlarmChoice } from "@/lib/sleep";
import { invalid, parseInput, ServiceError } from "./errors";
import { firstClassOn } from "./classes";
import { currentClock, currentDayEndHour } from "./settings";
import { calendarDate, timeOfDay } from "./validation";

export type SleepSettings = { fallAsleepMin: number };

/** A morning and its time. null: none set. */
export type WakeDay = { date: string; time: string | null };
/** The next morning to wake up on, with that day's first class. */
export type NextWake = WakeDay & { firstClass: string | null };

export type WakeWeek = {
  /** Monday. Wake-up weeks always start on Monday, like term weeks. */
  weekStart: string;
  days: WakeDay[];
  next: NextWake;
};

export type AlarmItem = {
  id: number;
  setAt: string;
  alarmAt: string;
  /** The alarm's Dublin date and time. */
  alarmDate: string;
  alarmTime: string;
  cycles: number;
};

export const wakeEntry = z.strictObject({
  date: calendarDate,
  time: timeOfDay.nullable().describe("HH:MM in Dublin time, or null to clear it."),
});

export const wakeTimesInput = z.strictObject({
  times: z.array(wakeEntry).min(1).max(31).describe("Mornings to set, one entry per date."),
});

export const alarmInput = z.strictObject({
  time: timeOfDay.optional().describe("The time the alarm was set for, HH:MM. Left out: get_bedtime's first choice now."),
  cycles: z.number().int().min(0).max(16).optional().describe("Worked out if left out."),
});

const MINUTE = 60_000;
/** How long choosing an alarm may take before it counts as a cycle less. */
const PICKING_MINUTES = 20;

export function sleepSettings(): SleepSettings {
  return getDb().select({ fallAsleepMin: settings.sleepFallAsleepMin }).from(settings).get() ?? { fallAsleepMin: SLEEP_DEFAULTS.fallAsleepMin };
}

function ownTimes(dates: string[]): Map<string, string> {
  if (dates.length === 0) return new Map();
  const rows = getDb().select().from(wakeTimes).where(inArray(wakeTimes.date, dates)).all();
  return new Map(rows.map((row) => [row.date, row.time]));
}

function wakeDays(dates: string[]): WakeDay[] {
  const own = ownTimes(dates);
  return dates.map((date) => ({ date, time: own.get(date) ?? null }));
}

/** The wake-up time set for a morning, if there is one. */
export function wakeTimeFor(date: string): string | null {
  return wakeDays([date])[0].time;
}

function weekOf(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The week's mornings (the current week, or the one a date is in) and the next wake-up. */
export function wakeWeek(date?: string, now = new Date()): WakeWeek {
  const weekStart = startOfWeek(date ? parseInput(calendarDate, date) : currentClock(now).day, "monday");
  return { weekStart, days: wakeDays(weekOf(weekStart)), next: nextMorning(now) };
}

/** The next morning to wake up on, whether or not it has a time. */
export function nextMorning(now = new Date()): NextWake {
  const next = nextWake(now, currentDayEndHour(), wakeTimeFor);
  return { ...next, firstClass: firstClassOn(next.date) };
}

/** Sets or clears mornings' own times. The last entry for a date wins. */
export function setWakeTimes(input: z.input<typeof wakeTimesInput>): WakeDay[] {
  const { times } = parseInput(wakeTimesInput, input);
  const latest = new Map(times.map((entry) => [entry.date, entry.time]));
  const db = getDb();
  db.transaction((tx) => {
    for (const [date, time] of latest) {
      if (time === null) tx.delete(wakeTimes).where(eq(wakeTimes.date, date)).run();
      else tx.insert(wakeTimes).values({ date, time }).onConflictDoUpdate({ target: wakeTimes.date, set: { time } }).run();
    }
  });
  return wakeDays([...latest.keys()].sort());
}

export type BedtimeResult = {
  wakeDate: string;
  wakeTime: string | null;
  firstClass: string | null;
  choices: Pick<AlarmChoice, "time" | "cycles" | "length" | "words" | "afterClass">[];
  prompt: string;
  /** The first choice, as the bedtime Shortcut read it before there were two. null while it's too early. */
  alarmAt: string | null;
  alarmDate: string | null;
  alarmTime: string | null;
  cycles: number | null;
  sleepMinutes: number | null;
  sentence: string;
};

/** The two alarms to choose from if Egor went to bed now. */
export function getBedtime(now = new Date()): BedtimeResult {
  const { date: wakeDate, time: wakeTime, firstClass } = nextMorning(now);
  const { choices, prompt } = bedtime({ now, wakeDate, wakeTime, firstClass, ...sleepSettings() });
  const first = choices.at(0);
  return {
    wakeDate,
    wakeTime,
    firstClass,
    choices: choices.map(({ time, cycles, length, words, afterClass }) => ({ time, cycles, length, words, afterClass })),
    prompt,
    alarmAt: first?.at.toISOString() ?? null,
    alarmDate: first?.date ?? null,
    alarmTime: first?.time ?? null,
    cycles: first?.cycles ?? null,
    sleepMinutes: first?.sleepMinutes ?? null,
    sentence: first ? `Alarm ${first.time} · ${first.cycles === 0 ? "under one cycle" : `${first.cycles} ${first.cycles === 1 ? "cycle" : "cycles"}`} · ${first.length}` : prompt,
  };
}

function alarmItem(row: typeof alarmLogs.$inferSelect): AlarmItem {
  const { date, hour, minute } = dublinParts(row.alarmAt);
  return {
    id: row.id,
    setAt: row.setAt.toISOString(),
    alarmAt: row.alarmAt.toISOString(),
    alarmDate: date,
    alarmTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    cycles: row.cycles,
  };
}

/** The night an instant belongs to: from noon to noon, by the date it began on. */
const nightOf = (instant: Date) => dayFor(instant, 12);

/** Records that the alarm was set: for the time given, or for the first choice now. A night has one: the last. */
export function logAlarm(input: z.input<typeof alarmInput> = {}, now = new Date()): AlarmItem {
  const { time, cycles } = parseInput(alarmInput, input);
  let alarmAt: Date;
  let count: number;
  if (time === undefined) {
    const { alarmAt: first, cycles: planned, prompt } = getBedtime(now);
    if (first === null || planned === null) throw new ServiceError("conflict", prompt);
    alarmAt = new Date(first);
    count = cycles ?? planned;
  } else {
    alarmAt = nextAt(now, time);
    const asleep = (alarmAt.getTime() - now.getTime()) / MINUTE - sleepSettings().fallAsleepMin;
    // Picking one takes a while: the alarm is still for the cycles it was offered with.
    count = cycles ?? Math.max(0, Math.floor((asleep + PICKING_MINUTES) / CYCLE_MINUTES));
  }
  if (alarmAt.getTime() - now.getTime() > 24 * 60 * MINUTE) throw invalid("That alarm is more than a day away.");
  return getDb().transaction((tx) => {
    const tonight = tx
      .select()
      .from(alarmLogs)
      .where(gte(alarmLogs.setAt, new Date(now.getTime() - 25 * 60 * MINUTE)))
      .all()
      .filter((row) => nightOf(row.setAt) === nightOf(now));
    if (tonight.length > 0) tx.delete(alarmLogs).where(inArray(alarmLogs.id, tonight.map((row) => row.id))).run();
    return alarmItem(tx.insert(alarmLogs).values({ setAt: now, alarmAt, cycles: count }).returning().get());
  });
}

/** The last alarms set, newest first. */
export function recentAlarms(limit = 7): AlarmItem[] {
  return getDb().select().from(alarmLogs).orderBy(desc(alarmLogs.setAt), desc(alarmLogs.id)).limit(limit).all().map(alarmItem);
}

/** The alarm set last night: the newest one set in the last 18 hours. */
export function lastNightAlarm(now = new Date()): AlarmItem | null {
  const row = getDb()
    .select()
    .from(alarmLogs)
    .where(and(gte(alarmLogs.setAt, new Date(now.getTime() - 18 * 60 * MINUTE)), lte(alarmLogs.setAt, now)))
    .orderBy(desc(alarmLogs.setAt), desc(alarmLogs.id))
    .get();
  return row ? alarmItem(row) : null;
}

export type Night = {
  /** The morning it ended on. */
  date: string;
  minutes: number;
  /** Worked out from the alarm, because Apple Health sent nothing. */
  estimate: boolean;
};

/** The nights that ended between two dates, in order: from Apple Health, else estimated from an alarm that has gone off. */
export function nightsBetween(from: string, to: string, now = new Date()): Night[] {
  const nights = new Map<string, Night>();
  const { fallAsleepMin } = sleepSettings();
  const rang = getDb()
    .select()
    .from(alarmLogs)
    .where(and(gte(alarmLogs.alarmAt, dublinInstant(from, "00:00")), lte(alarmLogs.alarmAt, now)))
    .orderBy(asc(alarmLogs.setAt))
    .all();
  for (const { setAt, alarmAt } of rang) {
    const { date } = dublinParts(alarmAt);
    const minutes = estimatedSleep(setAt, alarmAt, fallAsleepMin);
    if (date <= to && minutes > 0) nights.set(date, { date, minutes, estimate: true });
  }
  const sent = getDb()
    .select({ date: healthDays.date, minutes: healthDays.sleepMinutes })
    .from(healthDays)
    .where(and(between(healthDays.date, from, to), isNotNull(healthDays.sleepMinutes)))
    .all();
  for (const { date, minutes } of sent) nights.set(date, { date, minutes: minutes!, estimate: false });
  return [...nights.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Whether an alarm was ever logged, so there are nights to estimate. */
export function alarmsInUse(): boolean {
  return !!getDb().select({ id: alarmLogs.id }).from(alarmLogs).limit(1).get();
}

export type WeekPrompt = {
  weekStart: string;
  /** Today to Sunday, each prefilled: its own time, else last week's for that weekday, else null. */
  days: WakeDay[];
};

/**
 * Today's first open of the week asks for the week's wake-up times. Not once it's been answered or
 * put off, and not when every day left already has its own time.
 */
export function weekPrompt(now = new Date()): WeekPrompt | null {
  const { day } = currentClock(now);
  const weekStart = startOfWeek(day, "monday");
  const asked = getDb().select({ week: settings.sleepWeekAsked }).from(settings).get()?.week ?? null;
  if (asked === weekStart) return null;
  const dates = Array.from({ length: 7 - daysBetween(weekStart, day) }, (_, i) => addDays(day, i));
  const own = ownTimes(dates);
  if (dates.every((date) => own.has(date))) return null;
  const before = ownTimes(dates.map((date) => addDays(date, -7)));
  return {
    weekStart,
    days: dates.map((date) => ({ date, time: own.get(date) ?? before.get(addDays(date, -7)) ?? null })),
  };
}

/** Saves the week's times (if given) and stops the prompt until next week. */
export function answerWeekPrompt(times: z.input<typeof wakeEntry>[] | null, now = new Date()): void {
  const weekStart = startOfWeek(currentClock(now).day, "monday");
  getDb().transaction(() => {
    if (times && times.length > 0) setWakeTimes({ times });
    getDb().update(settings).set({ sleepWeekAsked: weekStart }).run();
  });
}

