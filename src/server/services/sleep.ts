// Sleep (§5): a wake-up time per morning, the bedtime alarm and its log.
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { alarmLogs, settings, wakeTimes } from "@/db/schema";
import { longDate } from "@/lib/dates";
import { addDays, daysBetween, dublinParts, startOfWeek } from "@/lib/day";
import { CYCLE_MINUTES, SLEEP_DEFAULTS, bedtime, nextAt, nextWake, type Bedtime } from "@/lib/sleep";
import { invalid, parseInput, ServiceError } from "./errors";
import { currentClock } from "./settings";
import { calendarDate, timeOfDay } from "./validation";

export type SleepSettings = { wakeDefault: string | null; fallAsleepMin: number; allowanceMin: number };

/** A morning: its own time (null: none set) and the time that counts (own, else the default). */
export type WakeDay = { date: string; time: string | null; wake: string | null };

export type WakeWeek = {
  /** Monday. Wake-up weeks always start on Monday, like term weeks. */
  weekStart: string;
  days: WakeDay[];
  defaultWake: string | null;
  /** The next morning to wake up on. */
  next: WakeDay;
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
  time: timeOfDay.nullable().describe("HH:MM in Dublin time, or null to clear it so the default applies."),
});

export const wakeTimesInput = z.strictObject({
  times: z.array(wakeEntry).min(1).max(31).describe("Mornings to set, one entry per date."),
});

export const alarmInput = z.strictObject({
  time: timeOfDay.optional().describe("The time the alarm was set for, HH:MM. Left out: the bedtime worked out now."),
  cycles: z.number().int().min(0).max(16).optional().describe("Sleep cycles, as get_bedtime gave them. Worked out if left out."),
});

const MINUTE = 60_000;

export function sleepSettings(): SleepSettings {
  const row = getDb()
    .select({ wakeDefault: settings.sleepWakeDefault, fallAsleepMin: settings.sleepFallAsleepMin, allowanceMin: settings.sleepAllowanceMin })
    .from(settings)
    .get();
  return row ?? { wakeDefault: SLEEP_DEFAULTS.wake, fallAsleepMin: SLEEP_DEFAULTS.fallAsleepMin, allowanceMin: SLEEP_DEFAULTS.allowanceMin };
}

function ownTimes(dates: string[]): Map<string, string> {
  if (dates.length === 0) return new Map();
  const rows = getDb().select().from(wakeTimes).where(inArray(wakeTimes.date, dates)).all();
  return new Map(rows.map((row) => [row.date, row.time]));
}

function wakeDays(dates: string[], wakeDefault: string | null): WakeDay[] {
  const own = ownTimes(dates);
  return dates.map((date) => {
    const time = own.get(date) ?? null;
    return { date, time, wake: time ?? wakeDefault };
  });
}

/** The time that counts for a morning: its own, else the default (null if there's neither). */
export function wakeTimeFor(date: string): string | null {
  return wakeDays([date], sleepSettings().wakeDefault)[0].wake;
}

function weekOf(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The week's mornings (the current week, or the one a date is in) and the next wake-up. */
export function wakeWeek(date?: string, now = new Date()): WakeWeek {
  const weekStart = startOfWeek(date ? parseInput(calendarDate, date) : currentClock(now).day, "monday");
  const { wakeDefault } = sleepSettings();
  const next = nextWakeDate(now);
  return { weekStart, days: wakeDays(weekOf(weekStart), wakeDefault), defaultWake: wakeDefault, next: wakeDays([next], wakeDefault)[0] };
}

function dayEndHourOf(): number {
  return getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? 4;
}

/** The next morning to wake up on, whether or not it has a time. */
export function nextWakeDate(now = new Date()): string {
  return nextWake(now, dayEndHourOf(), wakeTimeFor).date;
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
  return wakeDays([...latest.keys()].sort(), sleepSettings().wakeDefault);
}

export type BedtimeResult = Omit<Bedtime, "alarmAt"> & { alarmAt: string; usesDefault: boolean };

/** When to set the alarm if Egor went to sleep now. Throws a conflict when the next morning has no time. */
export function getBedtime(now = new Date()): BedtimeResult {
  const { fallAsleepMin, allowanceMin } = sleepSettings();
  const next = nextWake(now, dayEndHourOf(), wakeTimeFor);
  if (next.time === null) {
    throw new ServiceError("conflict", `No wake-up time for ${longDate(next.date)}. Set one first.`);
  }
  const result = bedtime({ now, wakeDate: next.date, wakeTime: next.time, fallAsleepMin, allowanceMin });
  return { ...result, alarmAt: result.alarmAt.toISOString(), usesDefault: !ownTimes([next.date]).has(next.date) };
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

/** Records that the alarm was set: for the time given, or for the bedtime worked out now. */
export function logAlarm(input: z.input<typeof alarmInput> = {}, now = new Date()): AlarmItem {
  const { time, cycles } = parseInput(alarmInput, input);
  let alarmAt: Date;
  let count: number;
  if (time === undefined) {
    const result = getBedtime(now);
    alarmAt = new Date(result.alarmAt);
    count = cycles ?? result.cycles;
  } else {
    alarmAt = nextAt(now, time);
    const sleepStart = Math.floor(now.getTime() / MINUTE) * MINUTE + sleepSettings().fallAsleepMin * MINUTE;
    count = cycles ?? Math.max(0, Math.floor((alarmAt.getTime() - sleepStart) / (CYCLE_MINUTES * MINUTE)));
  }
  if (alarmAt.getTime() - now.getTime() > 24 * 60 * MINUTE) throw invalid("That alarm is more than a day away.");
  const row = getDb().insert(alarmLogs).values({ setAt: now, alarmAt, cycles: count }).returning().get();
  return alarmItem(row);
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

export type WeekPrompt = {
  weekStart: string;
  /** Today to Sunday, each prefilled: its own time, else last week's for that weekday, else null (the default). */
  days: { date: string; time: string | null }[];
  defaultWake: string | null;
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
    defaultWake: sleepSettings().wakeDefault,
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

