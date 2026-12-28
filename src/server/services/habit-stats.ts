// Read-only figures worked out from the habit logs, for the screens and the API.
import { addDays, dayFor, startOfWeek, type WeekStart } from "@/lib/day";
import {
  completion,
  dailyAverage,
  habitDays,
  historyWeeks,
  isDone,
  percent,
  quitRuns,
  slipsPerWeek,
  streaks,
  sumCompletion,
  weeklyCompletion,
  type Completion,
  type HabitDay,
} from "@/lib/habits";
import type { HabitFigure, PatternHabit } from "@/lib/reviews";
import { countedOnce, daysOff, groupOf, habitsWithLogs, joined, sinceOf, slipItem, summarise, type HabitData, type HabitSummary, type SlipItem } from "./habits";

const HISTORY_WEEKS = 12;
const RECENT_DAYS = 14;

/** A habit with the strips and percentages its rows show. */
export type HabitCard = HabitSummary & {
  week: HabitDay[];
  /** The last 14 days, today last. */
  recent: HabitDay[];
  last30: Rate;
  /** Days with something logged: what deleting it would lose. */
  loggedDays: number;
};

export type Rate = Completion & { percent: number | null };

export type HabitOverview = {
  /** Every habit, archived ones included. */
  habits: HabitCard[];
  /** Active habits only, from here down. Those that share a streak count as one. */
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

/** The note on a day, and whether a linked habit was done instead. */
function finish({ notes, linked }: HabitData, day: HabitDay): HabitDay {
  const covered = day.state === "missed" && linked.some(({ row, logs }) => isDone(row, logs.get(day.date)));
  return { ...day, ...(covered && { state: "covered" }), ...(notes.has(day.date) && { note: notes.get(day.date) }) };
}

/** Days from `from` to `to` with the notes on them. */
function daysOf(entry: HabitData, from: string, to: string, today: string, weekStart: WeekStart): HabitDay[] {
  return habitDays(entry.row, entry.logs, from, to, today, sinceOf(entry), daysOff(entry, weekStart)).map((day) => finish(entry, day));
}

/** Ticks made out of ticks due between two days: by week for "times a week" habits, nothing for quit habits. */
function completionOf(entry: HabitData, days: HabitDay[], today: string, weekStart: WeekStart): Completion {
  if (entry.row.type === "quit" || days.length === 0) return { done: 0, due: 0 };
  if (entry.row.schedule !== "weekly") return completion(days, today);
  return weeklyCompletion(entry.row, entry.logs, days[0].date, days[days.length - 1].date, today, sinceOf(entry), daysOff(entry, weekStart));
}

export function habitOverview(today: string, weekStart: WeekStart): HabitOverview {
  const weekFrom = startOfWeek(today, weekStart);
  const figures = (entry: HabitData) => {
    const between = (from: string, to: string) => daysOf(entry, from, to, today, weekStart);
    const month = between(addDays(today, -29), today);
    const week = between(weekFrom, addDays(weekFrom, 6));
    const lastWeek = between(addDays(weekFrom, -7), addDays(weekFrom, -1));
    return {
      week,
      done: {
        week: completionOf(entry, week, today, weekStart),
        lastWeek: completionOf(entry, lastWeek, today, weekStart),
        month: completionOf(entry, month, today, weekStart),
      },
      recent: month.slice(-RECENT_DAYS),
    };
  };
  const entries = habitsWithLogs();
  const counted = countedOnce(entries.filter(({ row }) => row.archivedAt === null)).map(figures);
  const total = (pick: (habit: (typeof counted)[number]) => Completion) => rate(sumCompletion(counted.map(pick)));
  const thisWeek = total((h) => h.done.week);
  const lastWeek = total((h) => h.done.lastWeek);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekFrom, i);
    const due = counted.map((h) => h.week[i]).filter((d) => d.scheduled);
    return { date, done: due.filter((d) => d.state === "done").length, due: due.length };
  });

  return {
    habits: entries.map((entry) => {
      const { week, recent, done } = figures(entry);
      return { ...summarise(entry, today, weekStart), week, recent, loggedDays: entry.logs.size, last30: rate(done.month) };
    }),
    thisWeek: {
      ...thisWeek,
      change: thisWeek.percent === null || lastWeek.percent === null ? null : thisWeek.percent - lastWeek.percent,
      perDay: thisWeek.done / days.filter((d) => d.date <= today).length,
      days,
    },
    last30: total((h) => h.done.month),
  };
}

export type HabitPeriod = {
  /** What was due and done, over the habits that were still there at its end. Those that share a streak count as one. */
  total: Rate;
  /** The same habits the time before, in percent. */
  before: number | null;
  days: (Completion & { date: string })[];
  habits: (HabitFigure & { type: HabitData["row"]["type"]; schedule: HabitData["row"]["schedule"]; /** At the end of the period. */ streak: number; streakUnit: "day" | "week"; /** Names of the habits the streak is shared with. */ streakSharedWith: string[] })[];
  quit: { id: number; name: string; /** Days since the last slip, at the end of the period. */ current: number; best: number; slips: number }[];
};

/** The habits that count for a time that ended on `to`: added by then, and not archived before it was over. */
function countedBy(entries: HabitData[], to: string, dayEndHour: number): HabitData[] {
  return entries.filter((entry) => sinceOf(entry) <= to && (entry.row.archivedAt === null || dayFor(entry.row.archivedAt, dayEndHour) > to));
}

/** How the habits went between two days, both included, against the time before. For the reviews. */
export function habitPeriod(entries: HabitData[], range: { from: string; to: string }, before: { from: string; to: string }, now: { today: string; weekStart: WeekStart; dayEndHour: number }): HabitPeriod {
  const { today, weekStart } = now;
  const over = range.to < today;
  const until = over ? range.to : today;
  /** The streak at the end: what came later doesn't count, and a last day that was missed does. */
  const streakThen = (own: HabitData) => {
    const entry = joined(groupOf(own, counted));
    const logs = over ? new Map([...entry.logs].filter(([date]) => date <= range.to)) : entry.logs;
    return streaks(entry.row, logs, over ? addDays(range.to, 1) : today, daysOff(entry, weekStart), sinceOf(entry)).current;
  };
  const counted = countedBy(entries, range.to, now.dayEndHour);
  const kept = (entry: HabitData) => {
    const days = daysOf(entry, range.from, range.to, today, weekStart);
    return { days, own: completionOf(entry, days, today, weekStart), last: completionOf(entry, daysOf(entry, before.from, before.to, today, weekStart), today, weekStart) };
  };
  const tracked = counted.filter(({ row }) => row.type !== "quit");
  const habits = tracked.map((entry) => {
    const { own, last } = kept(entry);
    const { id, name, type, schedule } = entry.row;
    const streakSharedWith = groupOf(entry, counted).filter((one) => one !== entry).map(({ row }) => row.name);
    return { id, name, type, schedule, ...own, percent: percent(own), before: percent(last), streak: streakThen(entry), streakUnit: schedule === "weekly" ? ("week" as const) : ("day" as const), streakSharedWith };
  });
  const ticked = countedOnce(tracked).map(kept);
  const days: HabitPeriod["days"] = [];
  for (let date = range.from, i = 0; date <= range.to; date = addDays(date, 1), i++) {
    const due = ticked.map((habit) => habit.days[i]).filter((day) => day.scheduled && (date < today || day.state === "done"));
    days.push({ date, done: due.filter((day) => day.state === "done").length, due: due.length });
  }
  return {
    total: rate(sumCompletion(ticked.map(({ own }) => own))),
    before: percent(sumCompletion(ticked.map(({ last }) => last))),
    days,
    habits,
    quit: counted.filter(({ row }) => row.type === "quit").map((entry) => {
      const slips = entry.slips.map((slip) => slip.date);
      return { id: entry.row.id, name: entry.row.name, ...quitRuns(slips, sinceOf(entry), until), slips: slips.filter((date) => range.from <= date && date <= range.to).length };
    }),
  };
}

/** Every day of the habits with set days, linked ones as one, from the first day to `to`, for spotting patterns. */
export function habitPatternDays(entries: HabitData[], to: string, { today, weekStart, dayEndHour }: { today: string; weekStart: WeekStart; dayEndHour: number }): PatternHabit[] {
  return countedOnce(countedBy(entries, to, dayEndHour).filter(({ row }) => row.type !== "quit" && row.schedule !== "weekly" && row.archivedAt === null))
    .map((entry) => ({ id: entry.row.id, name: entry.row.name, days: daysOf(entry, sinceOf(entry), to, today, weekStart) }));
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
  const { row, logs } = entry;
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
    weeks: weeks.map((week) => week.map((day) => finish(entry, day))),
    slips: entry.slips.slice(0, RECENT_SLIPS).map(slipItem),
    slipWeeks: row.type === "quit" ? slipsPerWeek(entry.slips.map((slip) => slip.date), today, weekStart, HISTORY_WEEKS) : [],
  };
}
