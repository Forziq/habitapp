// Read-only figures worked out from the habit logs, for the screens and the API.
import { addDays, startOfWeek, type WeekStart } from "@/lib/day";
import {
  completion,
  dailyAverage,
  habitDays,
  historyWeeks,
  isDone,
  percent,
  slipsPerWeek,
  sumCompletion,
  weeklyCompletion,
  type Completion,
  type HabitDay,
} from "@/lib/habits";
import { daysOff, habitsWithLogs, sinceOf, slipItem, summarise, type HabitData, type HabitSummary, type SlipItem } from "./habits";

const HISTORY_WEEKS = 12;
const RECENT_DAYS = 14;

/** A habit with the strips and percentages its rows show. */
export type HabitCard = HabitSummary & {
  week: HabitDay[];
  /** The last 14 days, today last. */
  recent: HabitDay[];
  last30: number | null;
  /** Days with something logged: what deleting it would lose. */
  loggedDays: number;
};

export type Rate = Completion & { percent: number | null };

export type HabitOverview = {
  /** Every habit, archived ones included. */
  habits: HabitCard[];
  /** Active habits only, from here down. */
  thisWeek: Rate & {
    /** Points up or down on the whole of last week. */
    change: number | null;
    /** Habits done a day so far this week. */
    perDay: number;
    days: (Completion & { date: string })[];
  };
  last30: Rate;
};

const rate = (value: Completion): Rate => ({ ...value, percent: percent(value) });

/** Days from `from` to `to` with the notes on them. */
function daysOf(entry: HabitData, from: string, to: string, today: string, weekStart: WeekStart): HabitDay[] {
  const days = habitDays(entry.row, entry.logs, from, to, today, sinceOf(entry), daysOff(entry, weekStart));
  return days.map((day) => (entry.notes.has(day.date) ? { ...day, note: entry.notes.get(day.date) } : day));
}

/** Ticks made out of ticks due between two days: by week for "times a week" habits, nothing for quit habits. */
function completionOf(entry: HabitData, days: HabitDay[], today: string, weekStart: WeekStart): Completion {
  if (entry.row.type === "quit" || days.length === 0) return { done: 0, due: 0 };
  if (entry.row.schedule !== "weekly") return completion(days, today);
  return weeklyCompletion(entry.row, entry.logs, days[0].date, days[days.length - 1].date, today, sinceOf(entry), daysOff(entry, weekStart));
}

export function habitOverview(today: string, weekStart: WeekStart): HabitOverview {
  const weekFrom = startOfWeek(today, weekStart);
  const all = habitsWithLogs().map((entry) => {
    const between = (from: string, to: string) => daysOf(entry, from, to, today, weekStart);
    const month = between(addDays(today, -29), today);
    const week = between(weekFrom, addDays(weekFrom, 6));
    const lastWeek = between(addDays(weekFrom, -7), addDays(weekFrom, -1));
    return {
      active: entry.row.archivedAt === null,
      loggedDays: entry.logs.size,
      week,
      done: {
        week: completionOf(entry, week, today, weekStart),
        lastWeek: completionOf(entry, lastWeek, today, weekStart),
        month: completionOf(entry, month, today, weekStart),
      },
      summary: summarise(entry, today, weekStart),
      recent: month.slice(-RECENT_DAYS),
    };
  });

  const active = all.filter((h) => h.active);
  const total = (pick: (habit: (typeof all)[number]) => Completion) => rate(sumCompletion(active.map(pick)));
  const thisWeek = total((h) => h.done.week);
  const lastWeek = total((h) => h.done.lastWeek);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekFrom, i);
    const due = active.map((h) => h.week[i]).filter((d) => d.scheduled);
    return { date, done: due.filter((d) => d.state === "done").length, due: due.length };
  });

  return {
    habits: all.map(({ summary, week, recent, done, loggedDays }) => ({ ...summary, week, recent, loggedDays, last30: percent(done.month) })),
    thisWeek: {
      ...thisWeek,
      change: thisWeek.percent === null || lastWeek.percent === null ? null : thisWeek.percent - lastWeek.percent,
      perDay: thisWeek.done / days.filter((d) => d.date <= today).length,
      days,
    },
    last30: total((h) => h.done.month),
  };
}

export type HabitHistory = {
  habit: HabitSummary;
  /** The first day that counts: when it was added, or its first log. */
  since: string;
  last30: Rate;
  /** Average value a day over the last 30 days. */
  average: number | null;
  timesDone: number;
  loggedDays: number;
  /** The last 30 days, today last. */
  days: HabitDay[];
  /** The last 12 weeks, the one with today last. */
  weeks: HabitDay[][];
  /** Quit habits: the latest slips, newest first, and slips a week over the last 12 weeks. */
  slips: SlipItem[];
  slipWeeks: { from: string; slips: number }[];
};

const RECENT_SLIPS = 20;

export function habitHistory(habitId: number, today: string, weekStart: WeekStart): HabitHistory {
  const [entry] = habitsWithLogs(habitId);
  const { row, logs, notes } = entry;
  const since = sinceOf(entry);
  const days = daysOf(entry, addDays(today, -29), today, today, weekStart);
  const weeks = historyWeeks(row, logs, today, since, weekStart, HISTORY_WEEKS, daysOff(entry, weekStart));
  return {
    habit: summarise(entry, today, weekStart),
    since,
    last30: rate(completionOf(entry, days, today, weekStart)),
    average: row.type === "quit" ? null : dailyAverage(days, today),
    timesDone: [...logs.entries()].filter(([date, value]) => date <= today && isDone(row, value)).length,
    loggedDays: logs.size,
    days,
    weeks: weeks.map((week) => week.map((day) => (notes.has(day.date) ? { ...day, note: notes.get(day.date) } : day))),
    slips: entry.slips.slice(0, RECENT_SLIPS).map(slipItem),
    slipWeeks: row.type === "quit" ? slipsPerWeek(entry.slips.map((slip) => slip.date), today, weekStart, HISTORY_WEEKS) : [],
  };
}
