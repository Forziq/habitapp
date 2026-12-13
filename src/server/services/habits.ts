import { and, asc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { habitLogs, habits, type Habit } from "@/db/schema";
import { historyGrid, isDone, isScheduled, streaks, type GridCell } from "@/lib/habits";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { calendarDate, defined, idList, timeOfDay } from "./validation";

export type HabitSummary = {
  id: number;
  name: string;
  emoji: string;
  type: "check" | "count";
  target: number;
  unit: string | null;
  schedule: "daily" | "weekdays";
  weekdays: number;
  reminderTime: string | null;
  archived: boolean;
  todayValue: number;
  doneToday: boolean;
  scheduledToday: boolean;
  currentStreak: number;
  bestStreak: number;
};

/** No defaults here, so a partial update never resets a field that was left out. */
export const habitFields = z.object({
  name: z.string().trim().min(1, "Give the habit a name.").max(60),
  emoji: z.string().trim().max(16).describe("One emoji, or an empty string."),
  type: z.enum(["check", "count"]).describe("check: done or not done. count: a number towards a daily target."),
  target: z.number().int().min(1).max(10_000).describe("Daily target. Only used by count habits."),
  unit: z.string().trim().max(20).nullable().describe("Unit of a count habit, e.g. glasses."),
  schedule: z.enum(["daily", "weekdays"]).describe("daily, or only on the days set in weekdays."),
  weekdays: z
    .number()
    .int()
    .min(0)
    .max(127)
    .describe("Bitmask of days, used when schedule is weekdays: Mon 1, Tue 2, Wed 4, Thu 8, Fri 16, Sat 32, Sun 64. Mon+Wed+Fri is 21."),
  reminderTime: timeOfDay.nullable().describe("Daily reminder as HH:MM in Dublin time, or null for none."),
});
export const habitCreateInput = habitFields.partial().required({ name: true });
export const habitUpdateInput = habitFields.partial();

export type HabitInput = z.input<typeof habitCreateInput>;
export type HabitPatch = z.input<typeof habitUpdateInput>;
type HabitValues = z.output<typeof habitFields>;

const HABIT_DEFAULTS = {
  emoji: "",
  type: "check",
  target: 1,
  unit: null,
  schedule: "daily",
  weekdays: 127,
  reminderTime: null,
} as const satisfies Omit<HabitValues, "name">;

export const habitLogValue = z.number().int().min(0).max(100_000);

/** Rules that depend on more than one field. */
function normalise(h: HabitValues): HabitValues {
  if (h.schedule === "weekdays" && h.weekdays === 0) throw invalid("Pick at least one day.");
  return h.type === "check" ? { ...h, target: 1, unit: null } : { ...h, unit: h.unit || null };
}

function requireHabit(habitId: number): Habit {
  const row = getDb().select().from(habits).where(eq(habits.id, habitId)).get();
  if (!row) throw notFound("Unknown habit.");
  return row;
}

function logsByHabit(ids: number[]): Map<number, Map<string, number>> {
  const map = new Map<number, Map<string, number>>();
  if (ids.length === 0) return map;
  const rows = getDb().select().from(habitLogs).where(inArray(habitLogs.habitId, ids)).all();
  for (const r of rows) {
    if (!map.has(r.habitId)) map.set(r.habitId, new Map());
    map.get(r.habitId)!.set(r.date, r.value);
  }
  return map;
}

function summarise(h: Habit, logs: Map<string, number>, today: string): HabitSummary {
  const s = streaks(h, logs, today);
  return {
    id: h.id,
    name: h.name,
    emoji: h.emoji,
    type: h.type,
    target: h.target,
    unit: h.unit,
    schedule: h.schedule,
    weekdays: h.weekdays,
    reminderTime: h.reminderTime,
    archived: h.archivedAt !== null,
    todayValue: logs.get(today) ?? 0,
    doneToday: isDone(h, logs.get(today)),
    scheduledToday: isScheduled(h, today),
    currentStreak: s.current,
    bestStreak: s.best,
  };
}

/** Every habit, archived ones included, in the user's order. */
export function listHabits(today = currentDay()): HabitSummary[] {
  const rows = getDb().select().from(habits).orderBy(asc(habits.sortOrder), asc(habits.id)).all();
  const logs = logsByHabit(rows.map((h) => h.id));
  return rows.map((h) => summarise(h, logs.get(h.id) ?? new Map(), today));
}

export function getHabit(habitId: number, today = currentDay()): HabitSummary {
  const row = requireHabit(habitId);
  return summarise(row, logsByHabit([habitId]).get(habitId) ?? new Map(), today);
}

export function getHabitWithHistory(habitId: number, today = currentDay()): { habit: HabitSummary; grid: GridCell[][] } {
  const row = requireHabit(habitId);
  const logs = logsByHabit([habitId]).get(habitId) ?? new Map<string, number>();
  return { habit: summarise(row, logs, today), grid: historyGrid(row, logs, today) };
}

export function createHabit(input: HabitInput): HabitSummary {
  const values = normalise({ ...HABIT_DEFAULTS, ...defined(parseInput(habitCreateInput, input)) });
  const db = getDb();
  const last = db.select({ value: max(habits.sortOrder) }).from(habits).get()?.value ?? -1;
  const row = db
    .insert(habits)
    .values({ ...values, sortOrder: last + 1 })
    .returning({ id: habits.id })
    .get();
  return getHabit(row.id);
}

/** Changes the given fields and leaves the others as they are. */
export function updateHabit(habitId: number, patch: HabitPatch): HabitSummary {
  const changes = defined(parseInput(habitUpdateInput, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const { name, emoji, type, target, unit, schedule, weekdays, reminderTime } = requireHabit(habitId);
  const values = normalise({ name, emoji, type, target, unit, schedule, weekdays, reminderTime, ...changes });
  getDb().update(habits).set(values).where(eq(habits.id, habitId)).run();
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
}

export function reorderHabits(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((habitId, index) => {
      tx.update(habits).set({ sortOrder: index }).where(eq(habits.id, habitId)).run();
    });
  });
}

/** Sets the logged value for a day. 0 clears it. Future days are refused. */
export function setHabitLog(habitId: number, date: string, value: number): HabitSummary {
  const today = currentDay();
  if (!calendarDate.safeParse(date).success || date > today) throw invalid("You can't log that day.");
  if (!habitLogValue.safeParse(value).success) throw invalid("Invalid value.");
  requireHabit(habitId);

  const db = getDb();
  if (value === 0) {
    db.delete(habitLogs)
      .where(and(eq(habitLogs.habitId, habitId), eq(habitLogs.date, date)))
      .run();
  } else {
    db.insert(habitLogs)
      .values({ habitId, date, value })
      .onConflictDoUpdate({ target: [habitLogs.habitId, habitLogs.date], set: { value } })
      .run();
  }
  return getHabit(habitId, today);
}
