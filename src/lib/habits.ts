import { addDays, startOfWeek, weekdayIndex } from "./day";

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

export type GridCell = {
  date: string;
  value: number;
  scheduled: boolean;
  done: boolean;
  isToday: boolean;
  isFuture: boolean;
};

/**
 * Weeks (oldest first) of seven cells, Monday to Sunday. The last week is the
 * one containing today, so it may end with future days.
 */
export function historyGrid(
  habit: HabitRule,
  logs: LogMap,
  today: string,
  weeks = 12,
): GridCell[][] {
  const first = addDays(startOfWeek(today), -7 * (weeks - 1));
  const grid: GridCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row: GridCell[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(first, w * 7 + i);
      const value = logs.get(date) ?? 0;
      row.push({
        date,
        value,
        scheduled: isScheduled(habit, date),
        done: isDone(habit, logs.get(date)),
        isToday: date === today,
        isFuture: date > today,
      });
    }
    grid.push(row);
  }
  return grid;
}
