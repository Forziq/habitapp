import { and, asc, desc, eq, gte, inArray, isNotNull, lte, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { habitLogs, habitPauses, habitSlips, habits, settings, type Habit, type HabitSlip } from "@/db/schema";
import { addDays, dayFor, dublinParts, startOfWeek, type WeekStart } from "@/lib/day";
import {
  canShareStreak,
  eitherOf,
  firstDay,
  HABIT_TYPES,
  isDone,
  isPaused,
  isScheduled,
  NOTE_MAX_LENGTH,
  quitRuns,
  SCHEDULES,
  shareDays,
  skipsInWeek,
  streaks,
  weekStanding,
  type DaysOff,
  type Pause,
  type WeekStanding,
} from "@/lib/habits";
import { HEALTH_INFO, HEALTH_METRICS, type LogSource } from "@/lib/health";
import type { BookRef } from "@/lib/media";
import { bookRefs, requireLinkable } from "./books";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay, currentWeekStart } from "./settings";
import { calendarDate, defined, id, idList, timeOfDay } from "./validation";

/** Skip today: at most this many days a week per habit (Egor's choice). */
export const SKIPS_PER_WEEK = 1;
/** A timer left running longer than this only adds this much. */
export const MAX_TIMER_MINUTES = 600;
export const NOTE_MAX = NOTE_MAX_LENGTH;

export type HabitSummary = {
  id: number;
  name: string;
  emoji: string;
  type: (typeof HABIT_TYPES)[number];
  target: number;
  unit: string | null;
  schedule: (typeof SCHEDULES)[number];
  weekdays: number;
  perWeek: number;
  reminderTime: string | null;
  healthMetric: (typeof HEALTH_METRICS)[number] | null;
  healthThreshold: number | null;
  archived: boolean;
  todayValue: number;
  doneToday: boolean;
  scheduledToday: boolean;
  /** Due today and reminded: active, not paused or skipped, scheduled (a weekly habit only when it's a must), and no linked habit done instead. */
  dueToday: boolean;
  /** On Today's list: due, done today, not needed because a linked habit is done, or an active weekly habit (which can be ticked any day). */
  onToday: boolean;
  skippedToday: boolean;
  skipsLeft: number;
  /** The last day of the pause today is in. */
  pausedUntil: string | null;
  /** This week, for "times a week" habits. */
  weekProgress: WeekStanding | null;
  /** Weeks for "times a week" habits; for quit habits, days since the last slip. */
  streakUnit: "day" | "week";
  /** Shared with the habits in sharesStreakWith, if there are any. */
  currentStreak: number;
  bestStreak: number;
  /** The other active habits it shares its streak with: any of them done keeps it. */
  sharesStreakWith: { id: number; name: string }[];
  /** The same number for habits that share a streak. null: it shares with none. */
  streakGroup: number | null;
  /** One of sharesStreakWith is done today. */
  linkedDoneToday: boolean;
  noteToday: string;
  /** Today's value came from Apple Health. */
  fromHealthToday: boolean;
  timerStartedAt: string | null;
  lastSlipDate: string | null;
  slips: number;
  /** The book it's about: ticking it asks what was read. */
  book: BookRef | null;
};

/** No defaults here, so a partial update never resets a field that was left out. */
export const habitFields = z.object({
  name: z.string().trim().min(1, "Give the habit a name.").max(60),
  emoji: z.string().trim().max(16).describe("One emoji, or an empty string."),
  type: z
    .enum(HABIT_TYPES)
    .describe("check: done or not done. count: a number towards a daily target. duration: minutes towards a daily target, typed in or timed. quit: something to stop doing; no ticks, only slips (see log_slip)."),
  target: z.number().int().min(1).max(10_000).describe("Daily target of a count habit, or minutes of a duration habit."),
  unit: z.string().trim().max(20).nullable().describe("Unit of a count habit, e.g. glasses."),
  schedule: z.enum(SCHEDULES).describe("daily; weekdays: only on the days set in weekdays; weekly: any perWeek days each week."),
  weekdays: z
    .number()
    .int()
    .min(0)
    .max(127)
    .describe("Bitmask of days, used when schedule is weekdays: Mon 1, Tue 2, Wed 4, Thu 8, Fri 16, Sat 32, Sun 64. Mon+Wed+Fri is 21."),
  perWeek: z.number().int().min(1).max(6).describe("Days a week, used when schedule is weekly. The streak counts weeks that hit it."),
  reminderTime: timeOfDay.nullable().describe("Daily reminder as HH:MM in Dublin time, or null for none."),
  healthMetric: z
    .enum(HEALTH_METRICS)
    .nullable()
    .describe("Apple Health metric that ticks the habit when the phone sends it (see sync_health), or null for none. Not for quit habits."),
  healthThreshold: z
    .number()
    .int()
    .min(1)
    .max(200_000)
    .nullable()
    .describe("The habit is done for the day once healthMetric reaches this: steps, minutes asleep, workouts or mindful minutes."),
  bookId: id.nullable().describe("The book it's about (from list_media), or null for none. Doing the habit then asks what he read, and the answer is kept with the book. Not for quit habits."),
  sharesStreakWith: id
    .nullable()
    .describe("The id of a habit to share one streak with, or null to unlink it. A day counts for the streak when any of the linked habits was done; each still counts its own days. Only for daily habits that are ticked once, on both sides."),
});
export const habitCreateInput = habitFields.partial().required({ name: true });
export const habitUpdateInput = habitFields.partial();

export type HabitInput = z.input<typeof habitCreateInput>;
export type HabitPatch = z.input<typeof habitUpdateInput>;
type HabitValues = Omit<z.output<typeof habitFields>, "sharesStreakWith">;

const HABIT_DEFAULTS = {
  emoji: "",
  type: "check",
  target: 1,
  unit: null,
  schedule: "daily",
  weekdays: 127,
  perWeek: 3,
  reminderTime: null,
  healthMetric: null,
  healthThreshold: null,
  bookId: null,
} as const satisfies Omit<HabitValues, "name">;

export const MAX_LOG_VALUE = 100_000;
export const habitLogValue = z.number().int().min(0).max(MAX_LOG_VALUE);
export const checkinNote = z
  .string()
  .max(NOTE_MAX * 2)
  .transform((note) => note.replace(/\s+/g, " ").trim())
  .refine((note) => note.length <= NOTE_MAX, `Keep the note to ${NOTE_MAX} characters.`);

/** Rules that depend on more than one field. */
function normalise(h: HabitValues): HabitValues {
  if (h.type === "quit") return { ...h, target: 1, unit: null, schedule: "daily", weekdays: 127, reminderTime: null, healthMetric: null, healthThreshold: null, bookId: null };
  if (h.healthMetric === null) h = { ...h, healthThreshold: null };
  else if (h.healthThreshold === null) throw invalid("Say how much Health has to show to tick the habit.");
  else if (h.healthThreshold > HEALTH_INFO[h.healthMetric].max) throw invalid(`At most ${HEALTH_INFO[h.healthMetric].max.toLocaleString("en-GB")} ${HEALTH_INFO[h.healthMetric].unit}.`);
  if (h.schedule === "weekdays" && h.weekdays === 0) throw invalid("Pick at least one day.");
  if (h.type === "check") return { ...h, target: 1, unit: null };
  if (h.type === "duration") return { ...h, unit: null };
  return { ...h, unit: h.unit || null };
}

function requireHabit(habitId: number): Habit {
  const row = getDb().select().from(habits).where(eq(habits.id, habitId)).get();
  if (!row) throw notFound("Unknown habit.");
  return row;
}

export type HabitData = {
  row: Habit;
  /** date → value, days with something logged only. */
  logs: Map<string, number>;
  /** Days whose value came from Apple Health. */
  fromHealth: Set<string>;
  skipped: Set<string>;
  notes: Map<string, string>;
  pauses: Pause[];
  /** Newest first. */
  slips: HabitSlip[];
  book: BookRef | null;
  /** The other active habits it shares its streak with. */
  linked: HabitData[];
};

/** One habit, or every habit (archived ones included) in the user's order, with everything logged for them. */
export function habitsWithLogs(habitId?: number): HabitData[] {
  const db = getDb();
  const rows =
    habitId === undefined
      ? db.select().from(habits).orderBy(asc(habits.sortOrder), asc(habits.id)).all()
      : withLinked(requireHabit(habitId));
  if (rows.length === 0) return [];
  const books = bookRefs(rows.map((row) => row.mediaId));
  const data = new Map<number, HabitData>(
    rows.map((row) => [row.id, { row, logs: new Map(), fromHealth: new Set(), skipped: new Set(), notes: new Map(), pauses: [], slips: [], linked: [], book: (row.mediaId !== null && books.get(row.mediaId)) || null }]),
  );
  const ids = [...data.keys()];
  for (const log of db.select().from(habitLogs).where(inArray(habitLogs.habitId, ids)).all()) {
    const entry = data.get(log.habitId)!;
    if (log.status === "skipped") entry.skipped.add(log.date);
    else if (log.value > 0) {
      entry.logs.set(log.date, log.value);
      if (log.source === "health") entry.fromHealth.add(log.date);
    }
    if (log.note) entry.notes.set(log.date, log.note);
  }
  for (const p of db.select().from(habitPauses).where(inArray(habitPauses.habitId, ids)).orderBy(asc(habitPauses.fromDate)).all()) {
    data.get(p.habitId)!.pauses.push({ from: p.fromDate, to: p.toDate });
  }
  for (const slip of db.select().from(habitSlips).where(inArray(habitSlips.habitId, ids)).orderBy(desc(habitSlips.at)).all()) {
    data.get(slip.habitId)!.slips.push(slip);
  }
  const all = [...data.values()];
  const active = all.filter(({ row }) => row.archivedAt === null);
  for (const entry of active) entry.linked = groupOf(entry, active).filter((one) => one !== entry);
  return habitId === undefined ? all : [data.get(habitId)!];
}

/** The habit, then those with its streak group. */
function withLinked(habit: Habit): Habit[] {
  if (habit.streakGroup === null) return [habit];
  const others = getDb().select().from(habits).where(eq(habits.streakGroup, habit.streakGroup)).orderBy(asc(habits.sortOrder), asc(habits.id)).all();
  return [habit, ...others.filter((row) => row.id !== habit.id)];
}

/** The habits among `entries` that share a streak with this one, itself included. */
export function groupOf(entry: HabitData, entries: HabitData[]): HabitData[] {
  const { streakGroup } = entry.row;
  return streakGroup === null ? [entry] : entries.filter(({ row }) => row.streakGroup === streakGroup);
}

/** Linked habits as one habit: what counts is that any of them was done. */
export function joined(entries: HabitData[]): HabitData {
  if (entries.length === 1) return entries[0];
  const [first] = entries;
  const began = Math.min(...entries.map(({ row }) => row.createdAt.getTime()));
  const { logs, skipped, pauses } = shareDays(entries.map((entry) => ({ ...entry, since: sinceOf(entry) })));
  return { ...first, row: { ...first.row, name: eitherOf(entries.map(({ row }) => row)), createdAt: new Date(began) }, logs, skipped, pauses, notes: new Map(), linked: [] };
}

/** Every habit once, with linked ones joined where the first of them stands. */
export function countedOnce(entries: HabitData[]): HabitData[] {
  return entries.flatMap((entry) => {
    const group = groupOf(entry, entries);
    return group[0] === entry ? [joined(group)] : [];
  });
}

/** The habit with everything that counts for its streak. */
export const forStreak = (entry: HabitData): HabitData => joined([entry, ...entry.linked]);

export function daysOff({ skipped, pauses }: HabitData, weekStart: WeekStart): DaysOff {
  return { skipped, pauses, weekStart };
}

/** The first day that counts: when it was added, or its first log or slip if that's earlier. */
export function sinceOf({ row, logs, slips }: HabitData): string {
  const since = firstDay(dublinParts(row.createdAt).date, logs);
  return slips.reduce((first, slip) => (slip.date < first ? slip.date : first), since);
}

export function summarise(entry: HabitData, today: string, weekStart: WeekStart = "monday"): HabitSummary {
  const { row: h, logs, fromHealth, skipped, notes, pauses, slips, book } = entry;
  const off = daysOff(entry, weekStart);
  const weekFrom = startOfWeek(today, weekStart);
  const quit = h.type === "quit";
  const since = sinceOf(entry);
  const shared = forStreak(entry);
  const s = quit ? quitRuns(slips.map((slip) => slip.date), since, today) : streaks(h, shared.logs, today, daysOff(shared, weekStart), sinceOf(shared));
  const pause = pauses.find((p) => p.from <= today && today <= p.to);
  const week = h.schedule === "weekly" && !quit ? weekStanding(h, logs, today, off, since) : null;
  const doneToday = isDone(h, logs.get(today));
  const skippedToday = skipped.has(today);
  const active = h.archivedAt === null && !quit && !pause && !skippedToday;
  const linkedDoneToday = entry.linked.some((one) => isDone(one.row, one.logs.get(today)));
  const notNeeded = linkedDoneToday && !doneToday;
  const dueToday = active && !notNeeded && (week ? week.state === "must" : isScheduled(h, today));
  return {
    id: h.id,
    name: h.name,
    emoji: h.emoji,
    type: h.type,
    target: h.target,
    unit: h.unit,
    schedule: h.schedule,
    weekdays: h.weekdays,
    perWeek: h.perWeek,
    reminderTime: h.reminderTime,
    healthMetric: h.healthMetric,
    healthThreshold: h.healthThreshold,
    archived: h.archivedAt !== null,
    todayValue: logs.get(today) ?? 0,
    doneToday,
    scheduledToday: isScheduled(h, today),
    dueToday,
    onToday: dueToday || (active && (week !== null || notNeeded)) || (doneToday && h.archivedAt === null),
    skippedToday,
    skipsLeft: quit ? 0 : Math.max(0, SKIPS_PER_WEEK - skipsInWeek(skipped, weekFrom)),
    pausedUntil: pause?.to ?? null,
    weekProgress: week,
    streakUnit: week ? "week" : "day",
    currentStreak: s.current,
    bestStreak: s.best,
    sharesStreakWith: entry.linked.map(({ row }) => ({ id: row.id, name: row.name })),
    streakGroup: entry.linked.length > 0 ? h.streakGroup : null,
    linkedDoneToday,
    noteToday: notes.get(today) ?? "",
    fromHealthToday: fromHealth.has(today),
    timerStartedAt: h.timerStartedAt?.toISOString() ?? null,
    lastSlipDate: slips[0]?.date ?? null,
    slips: slips.length,
    book,
  };
}

/** The columns a habit's book goes in. Days before the link aren't asked about. */
function bookColumns(bookId: number | null, before: Pick<Habit, "mediaId" | "mediaSince"> | null): Pick<Habit, "mediaId" | "mediaSince"> {
  if (bookId === (before?.mediaId ?? null)) return { mediaId: before?.mediaId ?? null, mediaSince: before?.mediaSince ?? null };
  if (bookId === null) return { mediaId: null, mediaSince: null };
  requireLinkable(bookId);
  return { mediaId: bookId, mediaSince: currentDay() };
}

/** Every habit, archived ones included, in the user's order. */
export function listHabits(today = currentDay(), weekStart = currentWeekStart()): HabitSummary[] {
  return habitsWithLogs().map((entry) => summarise(entry, today, weekStart));
}

export function getHabit(habitId: number, today = currentDay()): HabitSummary {
  return summarise(habitsWithLogs(habitId)[0], today, currentWeekStart());
}

/**
 * The streak group of a habit linked to `otherId`: the other's own, or a new one for the two. null
 * unlinks it. Throws unless both can share a streak.
 */
function streakGroupWith(habitId: number | null, rule: Pick<Habit, "type" | "schedule">, otherId: number | null): number | null {
  if (otherId === null) return null;
  if (otherId === habitId) throw invalid("A habit can't share a streak with itself.");
  const other = requireHabit(otherId);
  if (!canShareStreak(rule) || !canShareStreak(other)) throw invalid("Only daily habits that are ticked once can share a streak.");
  if (other.archivedAt !== null) throw invalid(`“${other.name}” is archived. Restore it first.`);
  if (other.streakGroup !== null) return other.streakGroup;
  const db = getDb();
  const group = (db.select({ value: max(habits.streakGroup) }).from(habits).get()?.value ?? 0) + 1;
  db.update(habits).set({ streakGroup: group }).where(eq(habits.id, otherId)).run();
  return group;
}

/** A habit left alone in its group isn't linked any more. */
function clearLoneGroups(): void {
  const db = getDb();
  const grouped = db.select({ habitId: habits.id, group: habits.streakGroup }).from(habits).where(isNotNull(habits.streakGroup)).all();
  const alone = grouped.filter(({ group }) => grouped.filter((one) => one.group === group).length === 1).map(({ habitId }) => habitId);
  if (alone.length > 0) db.update(habits).set({ streakGroup: null }).where(inArray(habits.id, alone)).run();
}

export function createHabit(input: HabitInput): HabitSummary {
  const { sharesStreakWith = null, ...given } = defined(parseInput(habitCreateInput, input));
  const { bookId, ...values } = normalise({ ...HABIT_DEFAULTS, ...given });
  const db = getDb();
  const last = db.select({ value: max(habits.sortOrder) }).from(habits).get()?.value ?? -1;
  const row = db.transaction(() =>
    db
      .insert(habits)
      .values({ ...values, ...bookColumns(bookId, null), streakGroup: streakGroupWith(null, values, sharesStreakWith), sortOrder: last + 1, createdAt: new Date() })
      .returning({ id: habits.id })
      .get(),
  );
  return getHabit(row.id);
}

/** Changes the given fields and leaves the others as they are. */
export function updateHabit(habitId: number, patch: HabitPatch): HabitSummary {
  const { sharesStreakWith, ...changes } = defined(parseInput(habitUpdateInput, patch));
  if (Object.keys(changes).length === 0 && sharesStreakWith === undefined) throw invalid("Nothing to change.");
  const { streakGroup, name, emoji, type, target, unit, schedule, weekdays, perWeek, reminderTime, healthMetric, healthThreshold, timerStartedAt, mediaId, mediaSince } = requireHabit(habitId);
  const { bookId, ...values } = normalise({ name, emoji, type, target, unit, schedule, weekdays, perWeek, reminderTime, healthMetric, healthThreshold, bookId: mediaId, ...changes });
  const db = getDb();
  db.transaction(() => {
    // One that stops being a daily tick can't stay linked.
    const kept = canShareStreak(values) ? streakGroup : null;
    db.update(habits)
      .set({
        ...values,
        ...bookColumns(bookId, { mediaId, mediaSince }),
        streakGroup: sharesStreakWith === undefined ? kept : streakGroupWith(habitId, values, sharesStreakWith),
        timerStartedAt: values.type === "duration" ? timerStartedAt : null,
      })
      .where(eq(habits.id, habitId))
      .run();
    clearLoneGroups();
  });
  return getHabit(habitId);
}

export function setHabitArchived(habitId: number, archived: boolean): HabitSummary {
  const { archivedAt } = requireHabit(habitId);
  getDb()
    .update(habits)
    .set({ archivedAt: archived ? (archivedAt ?? new Date()) : null })
    .where(eq(habits.id, habitId))
    .run();
  return getHabit(habitId);
}

/** Permanent, with all its history. Only the app itself offers this, never the API or MCP. */
export function deleteHabit(habitId: number): void {
  getDb().delete(habits).where(eq(habits.id, habitId)).run();
  clearLoneGroups();
}

export function reorderHabits(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((habitId, index) => {
      tx.update(habits).set({ sortOrder: index }).where(eq(habits.id, habitId)).run();
    });
  });
}

function requireDay(date: string, today: string): void {
  if (!calendarDate.safeParse(date).success || date > today) throw invalid("You can't log that day.");
}

export function logRow(habitId: number, date: string) {
  return getDb()
    .select()
    .from(habitLogs)
    .where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date)))
    .get();
}

export type Day = { value: number; status: "done" | "skipped"; note: string; source: LogSource };

/**
 * Writes a day's row, or removes it once it holds nothing. keepEmpty keeps an empty manual row,
 * which tells Health the user cleared its tick.
 */
export function saveDay(habitId: number, date: string, day: Day, keepEmpty = false): void {
  const db = getDb();
  const where = and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date));
  if (day.value === 0 && day.status === "done" && day.note === "" && !keepEmpty) {
    db.delete(habitLogs).where(where).run();
    return;
  }
  db.insert(habitLogs)
    .values({ habitId, date, ...day })
    .onConflictDoUpdate({ target: [habitLogs.habitId, habitLogs.date], set: day })
    .run();
}

/** Sets the logged value for a day. 0 clears it. A value undoes a skip. Future days are refused. */
export function setHabitLog(habitId: number, date: string, value: number): HabitSummary {
  const today = currentDay();
  requireDay(date, today);
  if (!habitLogValue.safeParse(value).success) throw invalid("Invalid value.");
  if (requireHabit(habitId).type === "quit") throw invalid("A quit habit has no ticks: log a slip instead.");
  const row = logRow(habitId, date);
  saveDay(habitId, date, { value, status: "done", note: row?.note ?? "", source: "manual" }, row?.source === "health");
  return getHabit(habitId, today);
}

/**
 * Lets a day off, so it neither counts nor breaks the streak, or takes that back. At most
 * SKIPS_PER_WEEK days a week. A day that's already done can't be skipped.
 */
export function skipDay(habitId: number, date: string, skipped = true): HabitSummary {
  const today = currentDay();
  requireDay(date, today);
  const habit = requireHabit(habitId);
  if (habit.type === "quit") throw invalid("A quit habit has no days to skip.");
  const row = logRow(habitId, date);
  const note = row?.note ?? "";
  if (!skipped) {
    if (row?.status === "skipped") saveDay(habitId, date, { value: row.value, status: "done", note, source: "manual" });
    return getHabit(habitId, today);
  }
  if (row?.status === "skipped") return getHabit(habitId, today);
  if (isDone(habit, row?.value)) throw invalid("That day is already done.");
  const weekFrom = startOfWeek(date, currentWeekStart());
  const skips = getDb()
    .select({ date: habitLogs.date })
    .from(habitLogs)
    .where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.status, "skipped"), gte(habitLogs.date, weekFrom), lte(habitLogs.date, addDays(weekFrom, 6))))
    .all();
  if (skips.length >= SKIPS_PER_WEEK) throw invalid("You've already skipped a day this week.");
  // Any part done is kept, and comes back if the skip is taken back.
  saveDay(habitId, date, { value: row?.value ?? 0, status: "skipped", note, source: "manual" });
  return getHabit(habitId, today);
}

/** One line about a day. An empty note removes it. */
export function setCheckinNote(habitId: number, date: string, note: string): HabitSummary {
  const today = currentDay();
  requireDay(date, today);
  const text = parseInput(checkinNote, note);
  requireHabit(habitId);
  const row = logRow(habitId, date);
  saveDay(habitId, date, { value: row?.value ?? 0, status: row?.status ?? "done", note: text, source: row?.source ?? "manual" });
  return getHabit(habitId, today);
}

/**
 * Hides the habit and keeps its streak from today to `until` (included). A paused day can still be
 * logged, and adds to the streak. null ends a pause now.
 */
export function pauseHabit(habitId: number, until: string | null): HabitSummary {
  const today = currentDay();
  requireHabit(habitId);
  if (until !== null) {
    if (!calendarDate.safeParse(until).success || until < today) throw invalid("Pick today or a later day.");
    if (until > addDays(today, 365)) throw invalid("Pause for a year at most.");
  }
  const db = getDb();
  db.transaction((tx) => {
    // The pause today is in ends yesterday, or goes if it started today; pauses still to come go.
    const current = tx.select().from(habitPauses).where(and(eq(habitPauses.habitId, habitId), gte(habitPauses.toDate, today))).all();
    for (const pause of current) {
      if (pause.fromDate >= today) tx.delete(habitPauses).where(eq(habitPauses.id, pause.id)).run();
      else tx.update(habitPauses).set({ toDate: addDays(today, -1) }).where(eq(habitPauses.id, pause.id)).run();
    }
    if (until !== null) tx.insert(habitPauses).values({ habitId, fromDate: today, toDate: until }).run();
  });
  return getHabit(habitId, today);
}

function requireDuration(habitId: number): Habit {
  const habit = requireHabit(habitId);
  if (habit.type !== "duration") throw invalid("Only timed habits have a timer.");
  return habit;
}

/** Starts the timer of a duration habit. It runs on the server, so closing the app doesn't stop it. */
export function startTimer(habitId: number, now = new Date()): HabitSummary {
  const habit = requireDuration(habitId);
  if (habit.timerStartedAt) throw invalid("The timer is already running.");
  getDb().update(habits).set({ timerStartedAt: now }).where(eq(habits.id, habitId)).run();
  return getHabit(habitId);
}

/**
 * Stops the timer and adds the whole minutes to the day it was started on (up to
 * MAX_TIMER_MINUTES). With save false the time is thrown away.
 */
export function stopTimer(habitId: number, save = true, now = new Date()): { habit: HabitSummary; minutes: number; date: string } {
  const habit = requireDuration(habitId);
  const started = habit.timerStartedAt;
  if (!started) throw invalid("The timer isn't running.");
  const minutes = save ? Math.min(MAX_TIMER_MINUTES, Math.max(0, Math.round((now.getTime() - started.getTime()) / 60_000))) : 0;
  const date = dayFor(started, getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? 4);
  getDb().transaction((tx) => {
    tx.update(habits).set({ timerStartedAt: null }).where(eq(habits.id, habitId)).run();
    if (minutes === 0) return;
    const row = logRow(habitId, date);
    saveDay(habitId, date, { value: (row?.value ?? 0) + minutes, status: "done", note: row?.note ?? "", source: "manual" });
  });
  return { habit: getHabit(habitId), minutes, date };
}

export const slipInput = z.object({
  at: z.iso.datetime({ offset: true }).optional().describe("When it happened, ISO 8601. Now if left out."),
  note: checkinNote.optional().describe(`Optional, up to ${NOTE_MAX} characters.`),
});

/** Records a slip of a quit habit. It counts for the app day it happened on. */
export function logSlip(habitId: number, input: z.input<typeof slipInput>, now = new Date()): { habit: HabitSummary; slip: SlipItem } {
  const { at: atText, note = "" } = parseInput(slipInput, input);
  if (requireHabit(habitId).type !== "quit") throw invalid("Only quit habits have slips.");
  const at = atText ? new Date(atText) : now;
  if (at.getTime() > now.getTime() + 60_000) throw invalid("That time hasn't come yet.");
  const dayEndHour = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? 4;
  const row = getDb()
    .insert(habitSlips)
    .values({ habitId, at, date: dayFor(at, dayEndHour), note })
    .returning()
    .get();
  return { habit: getHabit(habitId), slip: slipItem(row) };
}

export type SlipItem = { id: number; at: string; date: string; note: string };

export function slipItem(slip: HabitSlip): SlipItem {
  return { id: slip.id, at: slip.at.toISOString(), date: slip.date, note: slip.note };
}

/** Permanent. Only the app offers this, for a slip logged by mistake. */
export function deleteSlip(slipId: number): void {
  getDb().delete(habitSlips).where(eq(habitSlips.id, slipId)).run();
}

export function isPausedOn(entry: HabitData, date: string): boolean {
  return isPaused(entry.pauses, date);
}
