// Body (§11): sleep and steps as Apple Health sent them, sleep it didn't send estimated from the alarm, and workouts from Health or from the habit linked to them.
import { between } from "drizzle-orm";
import { getDb } from "@/db/client";
import { healthDays } from "@/db/schema";
import { bodySummary, type BodyDay, type BodySummary } from "@/lib/body";
import { addDays, startOfWeek } from "@/lib/day";
import { isDone } from "@/lib/habits";
import { invalid, parseInput } from "./errors";
import { habitsWithLogs, type HabitData } from "./habits";
import { currentDay, currentWeekStart } from "./settings";
import { alarmsInUse, nightsBetween } from "./sleep";
import { calendarDate } from "./validation";

const forWorkouts = ({ row }: HabitData) => row.healthMetric === "workouts" && row.type !== "quit";

/** A workout habit is any habit linked to Workouts in Apple Health. An archived one still has its days. */
export function workoutHabits(): { id: number; name: string }[] {
  return habitsWithLogs().filter((entry) => forWorkouts(entry) && entry.row.archivedAt === null).map(({ row }) => ({ id: row.id, name: row.name }));
}

const inRange = (from: string, to: string) => getDb().select().from(healthDays).where(between(healthDays.date, from, to)).all();

/** Every day with a workout, in order. */
export function workoutDays(from: string, to: string): string[] {
  const days = new Set(inRange(from, to).filter((day) => (day.workouts ?? 0) > 0).map((day) => day.date));
  for (const { row, logs } of habitsWithLogs().filter(forWorkouts)) {
    for (const [date, value] of logs) if (from <= date && date <= to && isDone(row, value)) days.add(date);
  }
  return [...days].sort();
}

function bodyDays(from: string, to: string): BodyDay[] {
  const health = new Map(inRange(from, to).map((day) => [day.date, day]));
  const workouts = new Set(workoutDays(from, to));
  const nights = new Map(nightsBetween(from, to).map((night) => [night.date, night]));
  const days: BodyDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    days.push({ date, sleepMinutes: nights.get(date)?.minutes ?? null, sleepEstimated: nights.get(date)?.estimate ?? false, steps: health.get(date)?.steps ?? null, workout: workouts.has(date) });
  }
  return days;
}

export type BodyWeek = { from: string; to: string; days: BodyDay[]; summary: BodySummary; before: { days: BodyDay[]; summary: BodySummary } };

/** The week a date is in (this one if left out), and the one before it. */
export function bodyWeek(date?: string): BodyWeek {
  const today = currentDay();
  const asked = date === undefined ? today : parseInput(calendarDate, date);
  if (asked > today) throw invalid("That week hasn't come yet.");
  const from = startOfWeek(asked, currentWeekStart());
  const week = (start: string) => {
    const days = bodyDays(start, addDays(start, 6));
    return { days, summary: bodySummary(days, today) };
  };
  return { from, to: addDays(from, 6), ...week(from), before: week(addDays(from, -7)) };
}

/** Whether there is anything to show at all. */
export function bodyInUse(): boolean {
  return !!getDb().select({ date: healthDays.date }).from(healthDays).limit(1).get() || alarmsInUse() || workoutHabits().length > 0;
}
