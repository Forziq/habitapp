import { addDays, startOfWeek, weekdayIndex, type WeekStart } from "./day";

export type HabitRule = {
  type: "check" | "count";
  target: number;
  schedule: "daily" | "weekdays";
  /** Bit 0 = Monday … bit 6 = Sunday. */
  weekdays: number;
};

/** date → logged value */
export type LogMap = ReadonlyMap<string, number>;

export const ALL_WEEKDAYS = 0b1111111;

export function isScheduled(habit: HabitRule, date: string): boolean {
  if (habit.schedule === "daily") return true;
  return (habit.weekdays & (1 << weekdayIndex(date))) !== 0;
}

export function isDone(habit: HabitRule, value: number | undefined): boolean {
  if (value === undefined) return false;
  return habit.type === "count" ? value >= Math.max(1, habit.target) : value >= 1;
}

export type Streaks = { current: number; best: number };

/**
 * Streaks count scheduled days only. Unscheduled days neither add to nor
 * break a streak. Today, if not done yet, doesn't break the current streak.
 */
export function streaks(habit: HabitRule, logs: LogMap, today: string): Streaks {
  const doneDates = [...logs.keys()]
    .filter((d) => d <= today && isDone(habit, logs.get(d)))
    .sort();
  if (doneDates.length === 0 || !hasScheduledDay(habit)) return { current: 0, best: 0 };

  let best = 0;
  let run = 0;
  for (let d = doneDates[0]; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(habit, d)) continue;
    if (isDone(habit, logs.get(d))) {
      run += 1;
      best = Math.max(best, run);
    } else if (d !== today) {
      run = 0;
    }
  }
  // After the loop, run is the streak still alive at today.
  return { current: run, best };
}

function hasScheduledDay(habit: HabitRule): boolean {
  return habit.schedule === "daily" || (habit.weekdays & ALL_WEEKDAYS) !== 0;
}

/** off: not due that day, still to come, or before the habit existed. */
export type DayState = "done" | "part" | "missed" | "off";

export type HabitDay = { date: string; value: number; scheduled: boolean; state: DayState };

/** The state of a day that has been reached. Ticking a day that wasn't due still counts as done. */
export function dayState(habit: HabitRule, value: number, scheduled: boolean): DayState {
  if (isDone(habit, value)) return "done";
  if (value > 0) return "part";
  return scheduled ? "missed" : "off";
}

/** The first day that counts for a habit: the day it was added, or its first log if that's earlier. */
export function firstDay(createdOn: string, logs: LogMap): string {
  return [...logs.keys()].reduce((first, date) => (date < first ? date : first), createdOn);
}

/** Every day from `from` to `to`, oldest first. `since` is the habit's first day. */
export function habitDays(habit: HabitRule, logs: LogMap, from: string, to: string, today: string, since: string): HabitDay[] {
  const days: HabitDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const value = logs.get(date) ?? 0;
    const scheduled = isScheduled(habit, date) && date >= since;
    days.push({ date, value, scheduled, state: date > today ? "off" : dayState(habit, value, scheduled) });
  }
  return days;
}

/** The last `weeks` weeks (oldest first), seven days each. The last one contains today, so it may end with days to come. */
export function historyWeeks(habit: HabitRule, logs: LogMap, today: string, since: string, weekStart: WeekStart, weeks = 12): HabitDay[][] {
  const first = addDays(startOfWeek(today, weekStart), -7 * (weeks - 1));
  const days = habitDays(habit, logs, first, addDays(first, weeks * 7 - 1), today, since);
  return Array.from({ length: weeks }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

export type Completion = { done: number; due: number };

/** Ticks made out of ticks due. Today only counts once it's done: an open day isn't a missed one. */
export function completion(days: HabitDay[], today: string): Completion {
  const due = days.filter((d) => d.scheduled && (d.date < today || (d.date === today && d.state === "done")));
  return { done: due.filter((d) => d.state === "done").length, due: due.length };
}

export function sumCompletion(parts: Completion[]): Completion {
  return parts.reduce((sum, part) => ({ done: sum.done + part.done, due: sum.due + part.due }), { done: 0, due: 0 });
}

/** A whole percentage, or null when nothing was due. */
export function percent({ done, due }: Completion): number | null {
  return due === 0 ? null : Math.round((done / due) * 100);
}

/** Average value over the days that were due, leaving out today while it's still open. */
export function dailyAverage(days: HabitDay[], today: string): number | null {
  const counted = days.filter((d) => d.scheduled && (d.date < today || (d.date === today && d.state === "done")));
  if (counted.length === 0) return null;
  return counted.reduce((sum, d) => sum + d.value, 0) / counted.length;
}

const STEPS = [5000, 1000, 500, 100, 50, 10, 5];

/** How much one tap adds to a count habit: 1 for 8 glasses, 500 for 8,000 steps. */
export function countStep(target: number): number {
  return STEPS.find((step) => step <= target / 16) ?? 1;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Every day", "Mon to Sat" or "Mon, Wed, Fri". */
export function scheduleLabel({ schedule, weekdays }: Pick<HabitRule, "schedule" | "weekdays">): string {
  if (schedule === "daily" || weekdays === ALL_WEEKDAYS) return "Every day";
  const on = DAY_NAMES.map((_, bit) => bit).filter((bit) => weekdays & (1 << bit));
  const isRun = on.length > 2 && on[on.length - 1] - on[0] === on.length - 1;
  return isRun ? `${DAY_NAMES[on[0]]} to ${DAY_NAMES[on[on.length - 1]]}` : on.map((bit) => DAY_NAMES[bit]).join(", ");
}

/** "glass" from "glasses", for "+ 1 glass". */
export function singular(unit: string): string {
  if (/(ss|sh|ch|x)es$/i.test(unit)) return unit.slice(0, -2);
  return /[^s]s$/i.test(unit) ? unit.slice(0, -1) : unit;
}
