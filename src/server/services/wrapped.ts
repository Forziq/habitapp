// Wrapped (§12): the figures behind a year's cards, or a month's. Worked out each time from what was logged; nothing is kept.
import { and, isNotNull, isNull, min } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habitLogs, tasks, trades } from "@/db/schema";
import { appDayRange, dayFor, type WeekStart } from "@/lib/day";
import { isMonthPeriod, periodKind, periodRange } from "@/lib/goals";
import { isDone, percent, sumCompletion } from "@/lib/habits";
import { addMonths, monthRange } from "@/lib/money";
import type { StatGroup } from "@/lib/trading";
import { bestMonth, bestSetup, canWrap, longestRun, runDays, wrappedCards, yearToWrap, type Run, type WrappedCard, type WrappedMonth } from "@/lib/wrapped";
import { workoutDays } from "./body";
import { lessonsWritten, type LessonsWritten } from "./brain";
import { invalid } from "./errors";
import { listGoals, type GoalView } from "./goals";
import { habitPeriod, type HabitPeriod } from "./habit-stats";
import { countedOnce, daysOff, habitsWithLogs, sinceOf, type HabitData } from "./habits";
import { mediaStats, type MediaStats } from "./media-items";
import { firstEntryDate, moneyByList, type ListSum, type Sum } from "./money";
import { sleepPart, tradingParts, type TradingPart } from "./reviews";
import { currentDay, currentDayEndHour, currentWeekStart } from "./settings";
import { finishedTasks } from "./tasks";

type Range = { from: string; to: string };

export type Wrapped = Range & {
  /** "2026" or "2026-12". */
  period: string;
  today: string;
  weekStart: WeekStart;
  /** The cards worth showing, in order. */
  cards: WrappedCard[];
  /** null: there were no habits. */
  habits: { ticks: number; done: number; due: number; percent: number | null; days: HabitPeriod["days"]; months: WrappedMonth[] } | null;
  tasksDone: number;
  /** A year's only. null: nothing to compare. */
  bestMonth: WrappedMonth | null;
  streak: (Run & { habitId: number; name: string }) | null;
  workouts: { days: number; months: { month: string; days: number }[] };
  /** Those that have begun: a year's own first, then its months'. */
  goals: { done: number; all: GoalView[] };
  /** Each side apart, the one with most trades first. */
  trading: (TradingPart & { bestSetup: StatGroup | null })[];
  /** Trades with a rule marked, on both sides together. null: none has. */
  rules: { kept: number; marked: number } | null;
  /** The currency used most. */
  money: { currency: string; total: Sum; others: Sum[]; lists: ListSum[] } | null;
  media: MediaStats;
  lessons: LessonsWritten | null;
  /** Nights as long as they should be. null: no night was logged. */
  sleep: { good: number; nights: number; /** Of those, worked out from the alarm. */ estimated: number; target: number } | null;
};

/** The months of a period that have begun. */
function monthsOf({ from, to }: Range, today: string): string[] {
  const months: string[] = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7) && month <= today.slice(0, 7); month = addMonths(month, 1)) months.push(month);
  return months;
}

/** Month by month, so a habit archived in June still counts in the spring. */
function habitsOf(entries: HabitData[], range: Range, today: string, weekStart: WeekStart): Wrapped["habits"] {
  const now = { today, weekStart, dayEndHour: currentDayEndHour() };
  const ticked = entries.filter(({ row }) => row.type !== "quit");
  const ticks = ticked.reduce((sum, { row, logs }) => sum + [...logs].filter(([date, value]) => range.from <= date && date <= range.to && isDone(row, value)).length, 0);
  const months = monthsOf(range, today).map((month) => ({ month, ...habitPeriod(ticked, monthRange(month), monthRange(month), now) }));
  const total = sumCompletion(months.map((one) => one.total));
  if (ticks === 0 && total.due === 0) return null;
  return { ticks, ...total, percent: percent(total), days: months.flatMap(({ days }) => days), months: months.map(({ month, total: { done, due, percent: kept } }) => ({ month, done, due, percent: kept })) };
}

function streakOf(entries: HabitData[], range: Range, today: string, weekStart: WeekStart): Wrapped["streak"] {
  const runs = countedOnce(entries).flatMap((entry) => {
    const run = longestRun(entry.row, entry.logs, range, today, daysOff(entry, weekStart), sinceOf(entry));
    // One day isn't a streak.
    return run && run.length > 1 ? [{ ...run, habitId: entry.row.id, name: entry.row.name }] : [];
  });
  return runs.sort((a, b) => runDays(b) - runDays(a))[0] ?? null;
}

function rulesOf(parts: TradingPart[]): Wrapped["rules"] {
  const count = (key: string) => parts.reduce((sum, { stats }) => sum + (stats.byRules.find((one) => one.key === key)?.trades ?? 0), 0);
  const kept = count("kept");
  const marked = kept + count("broken");
  return marked === 0 ? null : { kept, marked };
}

/** The years to look back on, the latest first: from the first one with anything in it. */
export function wrappedYears(): string[] {
  const db = getDb();
  const dayEndHour = currentDayEndHour();
  const moments = [
    db.select({ at: min(tasks.completedAt) }).from(tasks).where(isNull(tasks.deletedAt)).get()?.at,
    db.select({ at: min(trades.entryAt) }).from(trades).where(and(isNull(trades.deletedAt), isNotNull(trades.pnlMinor))).get()?.at,
  ].flatMap((at) => (at ? [dayFor(at, dayEndHour)] : []));
  const days = [db.select({ date: min(habitLogs.date) }).from(habitLogs).get()?.date, firstEntryDate(), ...moments].filter((day) => !!day) as string[];
  if (days.length === 0) return [];
  const first = Number(days.sort()[0].slice(0, 4));
  const last = Number(yearToWrap(currentDay()));
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, back) => String(last - back));
}

/** A year has its own goals and its months'. A long one counts in the year it was reached, and in no other. */
const countsIn = ({ period, progress }: GoalView, year: string): boolean => (periodKind(period) === "long" ? progress.state === "done" && !!progress.reachedOn?.startsWith(year) : period.startsWith(year));

/** A year or a month, or the latest year there is. */
export function getWrapped(asked?: string): Wrapped {
  const today = currentDay();
  const period = asked ?? yearToWrap(today);
  if (!canWrap(period, today)) throw invalid(/^2\d{3}$/.test(period) ? `${period} can be looked back on from December ${period}.` : "Use a year, like 2026, or a month that has begun, like 2026-12.");
  const range = periodRange(period);
  const { from, to } = range;
  const weekStart = currentWeekStart();
  const dayEndHour = currentDayEndHour();
  const entries = habitsWithLogs();
  const habits = habitsOf(entries, range, today, weekStart);
  const workouts = workoutDays(from, to);
  const goals = (isMonthPeriod(period) ? listGoals(period) : listGoals().filter((goal) => countsIn(goal, period)).sort((a, b) => a.period.length - b.period.length || a.period.localeCompare(b.period))).filter((goal) => goal.progress.state !== "ahead");
  const trading = tradingParts(range).map((part) => ({ ...part, bestSetup: bestSetup(part.stats.bySetup) })).sort((a, b) => b.stats.overall.trades - a.stats.overall.trades);
  const money = moneyByList(range);
  const sleep = sleepPart(range);
  const found = {
    habits,
    tasksDone: finishedTasks(appDayRange(from, dayEndHour).start, appDayRange(to, dayEndHour).end).length,
    bestMonth: isMonthPeriod(period) || !habits ? null : bestMonth(habits.months),
    streak: streakOf(entries, range, today, weekStart),
    workouts: { days: workouts.length, months: monthsOf(range, today).map((month) => ({ month, days: workouts.filter((date) => date.startsWith(month)).length })) },
    goals: { done: goals.filter((goal) => goal.progress.state === "done").length, all: goals },
    trading,
    rules: rulesOf(trading),
    money: money && { currency: money.currency, total: money.total, others: money.others, lists: money.lists },
    media: mediaStats(from, to),
    lessons: lessonsWritten(from, to),
    sleep: sleep && { good: sleep.good, nights: sleep.nights.length, estimated: sleep.estimated, target: sleep.target },
  };
  const cards = wrappedCards(period, {
    total: (habits?.ticks ?? 0) + found.tasksDone > 0,
    best_month: found.bestMonth !== null,
    streak: found.streak !== null,
    workouts: workouts.length > 0,
    goals: goals.length > 0,
    trading: trading.length > 0,
    money: money !== null,
    media: found.media.items.length > 0,
    lessons: found.lessons !== null,
    rings: habits?.percent != null || goals.length > 0 || sleep !== null || found.rules !== null,
  });
  return { ...range, period, today, weekStart, cards, ...found };
}
