// The weekly and monthly reviews (§11): everything other parts of the app logged, over one week or month, and what
// Egor saved with it. Figures are worked out each time; only the plan and the one thing to change are kept.
import { and, asc, between, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { energyLog, healthDays, lists, reviews, stuckLogs, tasks, type Review } from "@/db/schema";
import { addDays, appDayRange, dayFor, dublinParts, startOfWeek, type WeekStart } from "@/lib/day";
import { addMonths, formatMoney, isMonth, monthRange } from "@/lib/money";
import {
  CHANGE_MAX,
  energyByPart,
  habitPatterns,
  moneyWeeks,
  monthToReview,
  moodPattern,
  pushedPatterns,
  sleepPattern,
  spendingPattern,
  standouts,
  stuckByType,
  stuckPattern,
  weekToReview,
  type EnergyPart,
  type Pattern,
  type PlannedTask,
  type ReviewKind,
  type StuckRow,
} from "@/lib/reviews";
import { CYCLE_MINUTES, GOOD_NIGHT_CYCLES } from "@/lib/sleep";
import { SIDE_LABELS, TRADING_SIDES, type TradeKind, type TradingSide, type TradingStats } from "@/lib/trading";
import { workoutDays } from "./body";
import { classesBetween } from "./classes";
import { invalid, notFound, parseInput } from "./errors";
import { listGoals, type GoalView } from "./goals";
import { habitPatternDays, habitPeriod, type HabitPeriod } from "./habit-stats";
import { habitsWithLogs, type HabitData } from "./habits";
import { mediaStats, type MediaStats } from "./media-items";
import { entriesBetween, moneyListItems, sumEntries, type MoneyListItem, type Sum } from "./money";
import { moneyCharts, type CategoryShare } from "./money-charts";
import { currentDay, currentDayEndHour, currentReviewDay, currentTradingMode, currentWeekStart } from "./settings";
import { carriedOver, overdueAt, timesPutOff, type TaskRef } from "./task-moves";
import { completionTimes, finishedTasks, isOpenTask, listTasks, requireTaskItem, tasksByIds, updateTask } from "./tasks";
import { getTradingStats } from "./trading";
import { calendarDate, id } from "./validation";

const WEEK = 7;
/** Weekly patterns look at this many weeks, the one reviewed included. */
const PATTERN_WEEKS = 4;
const PLAN_TASKS = 500;

// What was saved ------------------------------------------------------------------------------

export type SavedReview = { id: number; kind: ReviewKind; period: string; change: string; plan: PlannedTask[]; savedAt: string };

const toSaved = ({ id: reviewId, kind, period, change, plan, updatedAt }: Review): SavedReview => ({ id: reviewId, kind, period, change, plan, savedAt: updatedAt.toISOString() });

/** By any day in it, so a week saved before the first day of the week was changed is still found. */
function savedRow(kind: ReviewKind, period: string): Review | undefined {
  const same = kind === "month" ? eq(reviews.period, period) : between(reviews.period, period, addDays(period, WEEK - 1));
  return getDb().select().from(reviews).where(and(eq(reviews.kind, kind), same)).orderBy(asc(reviews.period)).get();
}

function saved(kind: ReviewKind, period: string): SavedReview | null {
  const row = savedRow(kind, period);
  return row ? toSaved(row) : null;
}

/** What he set out to change in a month, in the review of the one before. "" when there is nothing. */
export const changeFor = (month: string): string => saved("month", addMonths(month, -1))?.change ?? "";

/** The first day of the latest week to review. null: its review is saved. */
export function dueWeek(now = new Date()): string | null {
  const week = weekToReview(currentDay(now), currentWeekStart(), currentReviewDay());
  return savedRow("week", week) ? null : week;
}

// Shared between the two ------------------------------------------------------------------------

type Now = { today: string; weekStart: WeekStart; dayEndHour: number };
const nowIs = (): Now => ({ today: currentDay(), weekStart: currentWeekStart(), dayEndHour: currentDayEndHour() });

/** The moments a range of days begins and ends. */
function moments(from: string, to: string, dayEndHour: number): { start: Date; end: Date } {
  return { start: appDayRange(from, dayEndHour).start, end: appDayRange(to, dayEndHour).end };
}

export type HabitsPart = Pick<HabitPeriod, "days" | "habits" | "quit"> & {
  percent: number | null;
  done: number;
  due: number;
  /** Points up or down on the time before. */
  change: number | null;
  best: HabitPeriod["habits"];
  slipping: HabitPeriod["habits"];
};

type Range = { from: string; to: string };

/** null: there were no habits yet. */
function habitsPart(entries: HabitData[], range: Range, before: Range, now: Now): HabitsPart | null {
  const { total, before: last, days, habits, quit } = habitPeriod(entries, range, before, now);
  if (habits.length + quit.length === 0) return null;
  return { ...total, change: total.percent === null || last === null ? null : total.percent - last, days, habits, quit, ...standouts(habits) };
}

export type TradingPart = { side: TradingSide; name: string; kind: TradeKind; currency: string; currencies: string[]; stats: TradingStats };

/** Each side with closed trades: live ones, or paper ones if the journal is in Paper mode. Its most used currency. */
function tradingParts({ from, to }: Range): TradingPart[] {
  return TRADING_SIDES.flatMap((side) => {
    const kind: TradeKind = side === "solana" ? "live" : currentTradingMode();
    const { stats, currency, currencies } = getTradingStats({ from, to, side, kind });
    return currency === null || stats.overall.trades === 0 ? [] : [{ side, name: SIDE_LABELS[side], kind, currency, currencies, stats }];
  });
}

// The week ---------------------------------------------------------------------------------------

export type PlanDay = { date: string; classes: { title: string; start: string }[]; tasks: TaskRef[] };

export type WeekReview = Range & {
  today: string;
  saved: SavedReview | null;
  habits: HabitsPart | null;
  tasks: {
    done: number;
    days: { date: string; done: number }[];
    /** Due by the end of the week and not done by then. */
    overdue: TaskRef[];
    /** Moved to a day after the week. */
    carriedOver: TaskRef[];
    /** What the review before put on this week. null: nothing. */
    planned: { done: number; total: number } | null;
  };
  trading: TradingPart[];
  patterns: Pattern[];
  /** The week to plan. open: it isn't over. */
  next: Range & { open: boolean; days: PlanDay[]; /** Overdue first, then those without a date. An assignment keeps its deadline. */ toPlace: TaskRef[] };
};

function weekOf(date: string | undefined, { today, weekStart }: Now): Range {
  const from = date === undefined ? weekToReview(today, weekStart, currentReviewDay()) : startOfWeek(parseInput(calendarDate, date), weekStart);
  if (from > today) throw invalid("That week hasn't come yet.");
  return { from, to: addDays(from, WEEK - 1) };
}

function plannedFor(week: string, end: Date): WeekReview["tasks"]["planned"] {
  const plan = saved("week", addDays(week, -WEEK))?.plan ?? [];
  const ids = tasksByIds(plan.map(({ taskId }) => taskId)).map((task) => task.id);
  if (ids.length === 0) return null;
  return { done: [...completionTimes(ids).values()].filter((at) => at < end).length, total: ids.length };
}

function nextWeek(week: string, today: string): WeekReview["next"] {
  const from = addDays(week, WEEK);
  const to = addDays(from, WEEK - 1);
  const classes = classesBetween(from, to).filter((one) => one.status !== "cancelled");
  const open = listTasks({ limit: PLAN_TASKS });
  const ref = ({ id: taskId, title, listName, dueDate }: (typeof open)[number]): TaskRef => ({ id: taskId, title, listName, dueDate });
  const first = from > today ? from : today;
  return {
    from,
    to,
    open: to >= today,
    days: Array.from({ length: WEEK }, (_, index) => {
      const date = addDays(from, index);
      return { date, classes: classes.filter((one) => one.date === date).map(({ title, start }) => ({ title, start })), tasks: open.filter((task) => task.dueDate === date).map(ref) };
    }),
    toPlace: [...open.filter((task) => task.dueDate !== null && task.dueDate < first), ...open.filter((task) => task.dueDate === null)].filter((task) => !task.isAssignment).map(ref),
  };
}

/** The week a date is in, or the latest one there is to review. */
export function weekReview(date?: string): WeekReview {
  const now = nowIs();
  const { today, dayEndHour } = now;
  const range = weekOf(date, now);
  const { from, to } = range;
  const { start, end } = moments(from, to, dayEndHour);
  const entries = habitsWithLogs();
  const finished = finishedTasks(start, end).map((task) => dayFor(task.completedAt, dayEndHour));
  const since = addDays(from, -WEEK * (PATTERN_WEEKS - 1));
  return {
    ...range,
    today,
    saved: saved("week", from),
    habits: habitsPart(entries, range, { from: addDays(from, -WEEK), to: addDays(from, -1) }, now),
    tasks: {
      done: finished.length,
      days: Array.from({ length: WEEK }, (_, index) => addDays(from, index)).map((day) => ({ date: day, done: finished.filter((one) => one === day).length })),
      overdue: overdueAt(end, to < today ? to : addDays(today, -1)),
      carriedOver: carriedOver(to, start, end),
      planned: plannedFor(from, end),
    },
    trading: tradingParts(range),
    patterns: [
      ...habitPatterns(habitPatternDays(entries, to, now), { since, from, today }),
      ...pushedPatterns(timesPutOff(appDayRange(since, dayEndHour).start, end)),
    ],
    next: nextWeek(from, today),
  };
}

// The month --------------------------------------------------------------------------------------

export type MonthReview = Range & {
  month: string;
  today: string;
  weekStart: WeekStart;
  saved: SavedReview | null;
  /** What the review before set out to change this month. */
  aim: string;
  highlights: {
    /** The longest streak still going at the end. */
    streak: { habitId: number; name: string; length: number; unit: "day" | "week" } | null;
    tasksDone: number;
    workouts: number;
    goalsDone: number;
    media: MediaStats;
  };
  habits: HabitsPart | null;
  /** The currency most used. null: no entries. */
  money: { currency: string; total: Sum; others: Sum[]; weeks: { from: string; expense: number; income: number }[]; lists: { list: MoneyListItem; expense: number; income: number }[]; categories: CategoryShare[] } | null;
  trading: TradingPart[];
  goals: GoalView[];
  sleep: { average: number; /** Minutes of a good night. */ target: number; good: number; nights: { date: string; minutes: number }[] } | null;
  /** null: the level was never set. */
  energy: EnergyPart[] | null;
  stuck: StuckRow[];
  patterns: Pattern[];
};

function moneyPart(month: string, now: Now): MonthReview["money"] {
  const entries = entriesBetween(monthRange(month));
  const sums = sumEntries(entries);
  // By how often it's used, not by amount: they can't be compared.
  const used = (currency: string) => entries.filter((entry) => entry.currency === currency).length;
  const [total] = [...sums].sort((a, b) => used(b.currency) - used(a.currency));
  if (!total) return null;
  const own = entries.filter((entry) => entry.currency === total.currency);
  return {
    currency: total.currency,
    total,
    others: sums.filter((sum) => sum !== total),
    weeks: moneyWeeks(own, month, now.weekStart),
    lists: moneyListItems(true)
      .map((list) => ({ list, sum: sumEntries(own.filter((entry) => entry.listId === list.id))[0] }))
      .flatMap(({ list, sum }) => (sum ? [{ list, expense: sum.expense, income: sum.income }] : []))
      .sort((a, b) => b.expense + b.income - (a.expense + a.income)),
    categories: moneyCharts({ month, today: now.today, currency: total.currency }).categories,
  };
}

function sleepPart({ from, to }: Range): MonthReview["sleep"] {
  const nights = getDb().select({ date: healthDays.date, minutes: healthDays.sleepMinutes }).from(healthDays).where(between(healthDays.date, from, to)).orderBy(asc(healthDays.date)).all().flatMap(({ date, minutes }) => (minutes === null ? [] : [{ date, minutes }]));
  if (nights.length === 0) return null;
  const target = GOOD_NIGHT_CYCLES * CYCLE_MINUTES;
  return { average: Math.round(nights.reduce((sum, { minutes }) => sum + minutes, 0) / nights.length), target, good: nights.filter(({ minutes }) => minutes >= target).length, nights };
}

function energyPart(start: Date, end: Date, dayEndHour: number): EnergyPart[] | null {
  const rows = getDb().select().from(energyLog).where(and(gte(energyLog.at, start), lt(energyLog.at, end))).all();
  return rows.length === 0 ? null : energyByPart(rows.map(({ at, level }) => ({ hour: dublinParts(at).hour, level })), dayEndHour);
}

function stuckPart(start: Date, end: Date): StuckRow[] {
  const rows = getDb()
    .select({ reason: stuckLogs.reason, taskId: tasks.id, isAssignment: tasks.isAssignment, listName: lists.name })
    .from(stuckLogs)
    .leftJoin(tasks, eq(tasks.id, stuckLogs.taskId))
    .leftJoin(lists, eq(lists.id, tasks.listId))
    .where(and(gte(stuckLogs.at, start), lt(stuckLogs.at, end)))
    .all();
  return stuckByType(rows.map(({ reason, taskId, isAssignment, listName }) => ({ reason, type: taskId === null ? "Deleted tasks" : isAssignment ? "Assignments" : listName! })));
}

function monthPatterns({ month, from, to, habits, sleep, trading, money, stuck }: Omit<MonthReview, "patterns">, entries: HabitData[], start: Date, end: Date, now: Now): Pattern[] {
  const slept = new Map(sleep?.nights.map(({ date, minutes }) => [date, minutes]));
  const money_ = money && spendingPattern(money.categories.flatMap(({ category, minor, before }) => (category ? [{ name: category.name, minor, before }] : [])), (minor) => formatMoney(minor, money.currency), month);
  return [
    ...habitPatterns(habitPatternDays(entries, to, now), { since: from, from, today: now.today }),
    sleepPattern((habits?.days ?? []).map((day) => ({ ...day, sleepMinutes: slept.get(day.date) ?? null }))),
    moodPattern(trading.flatMap(({ stats }) => stats.moodRules)),
    money_,
    stuckPattern(stuck),
    ...pushedPatterns(timesPutOff(start, end)),
  ].filter((pattern) => pattern !== null);
}

function requireMonth(month: string): string {
  if (!isMonth(month)) throw invalid("Use a month, like 2026-12.");
  return month;
}

/** A month, or the latest one there is to review. */
export function monthReview(asked?: string): MonthReview {
  const now = nowIs();
  const { today, dayEndHour, weekStart } = now;
  const month = asked === undefined ? monthToReview(today) : requireMonth(asked);
  if (month > today.slice(0, 7)) throw invalid("That month hasn't come yet.");
  const range = monthRange(month);
  const { from, to } = range;
  const { start, end } = moments(from, to, dayEndHour);
  const entries = habitsWithLogs();
  const habits = habitsPart(entries, range, monthRange(addMonths(month, -1)), now);
  const longest = [...(habits?.habits ?? [])].sort((a, b) => b.streak * (b.streakUnit === "week" ? WEEK : 1) - a.streak * (a.streakUnit === "week" ? WEEK : 1))[0];
  const goals = [...listGoals(month), ...listGoals(month.slice(0, 4))];
  const review = {
    ...range,
    month,
    today,
    weekStart,
    saved: saved("month", month),
    aim: changeFor(month),
    highlights: {
      streak: longest && longest.streak > 0 ? { habitId: longest.id, name: longest.name, length: longest.streak, unit: longest.streakUnit } : null,
      tasksDone: finishedTasks(start, end).length,
      workouts: workoutDays(from, to).length,
      goalsDone: goals.filter((goal) => goal.period === month && goal.progress.state === "done").length,
      media: mediaStats(from, to),
    },
    habits,
    money: moneyPart(month, now),
    trading: tradingParts(range),
    goals,
    sleep: sleepPart(range),
    energy: energyPart(start, end, dayEndHour),
    stuck: stuckPart(start, end),
  };
  return { ...review, patterns: monthPatterns(review, entries, start, end, now) };
}

/** A saved review as a lesson can be drawn from it: what he set out to change, and what kept happening. */
export type ReviewNotes = { kind: ReviewKind; period: string; change: string; patterns: Pick<Pattern, "kind" | "title" | "detail">[] };

export function reviewNotes(reviewId: number): ReviewNotes {
  const row = getDb().select().from(reviews).where(eq(reviews.id, reviewId)).get();
  if (!row) throw notFound("Unknown review.");
  const { patterns } = row.kind === "week" ? weekReview(row.period) : monthReview(row.period);
  return { kind: row.kind, period: row.period, change: row.change, patterns: patterns.map(({ kind, title, detail }) => ({ kind, title, detail })) };
}

// Saving -------------------------------------------------------------------------------------------

const MAX_PLANNED = 50;

export const reviewPlanInput = z.strictObject({
  week: calendarDate.optional().describe("Any day of the week that was reviewed. Its plan is for the week after."),
  month: z.string().refine(isMonth, "Use a month, like 2026-12.").optional().describe("The month that was reviewed, like 2026-12."),
  tasks: z
    .array(z.strictObject({ id, date: calendarDate }))
    .max(MAX_PLANNED)
    .optional()
    .describe("With week: open tasks and the day of the next week each is moved to. An assignment keeps its deadline until it's overdue."),
  change: z
    .string()
    .max(CHANGE_MAX * 2)
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .refine((text) => text.length <= CHANGE_MAX, `Keep it to ${CHANGE_MAX} characters.`)
    .optional()
    .describe("With month: the one thing Egor wants to change next month, in his words. Shown in Grow during that month."),
});
export type ReviewPlanInput = z.input<typeof reviewPlanInput>;

/** Moves the tasks to their days and keeps what was asked for. What is left out stays as it was saved before. */
function placeTasks(week: Range, asked: { id: number; date: string }[], { today }: Now): PlannedTask[] {
  const next = { from: addDays(week.from, WEEK), to: addDays(week.to, WEEK) };
  return asked.map(({ id: taskId, date }) => {
    if (date < next.from || date > next.to) throw invalid(`Choose a day from ${next.from} to ${next.to}.`);
    if (date < today) throw invalid("That day is over.");
    const task = requireTaskItem(taskId);
    if (!isOpenTask(taskId)) throw invalid(`“${task.title}” is done already.`);
    if (task.isAssignment && task.dueDate !== null && task.dueDate >= today && task.dueDate !== date) throw invalid(`“${task.title}” is an assignment: its date is the deadline.`);
    if (task.dueDate !== date) updateTask(taskId, { dueDate: date });
    return { taskId, date };
  });
}

/** Saves a review, which also marks it as done. */
export function saveReview(input: ReviewPlanInput): SavedReview {
  const { week, month, tasks: asked, change } = parseInput(reviewPlanInput, input);
  if ((week === undefined) === (month === undefined)) throw invalid("Give the week or the month that was reviewed.");
  if (week === undefined && asked) throw invalid("Tasks go with a week.");
  if (month === undefined && change !== undefined) throw invalid("The one thing to change goes with a month.");
  const now = nowIs();
  if (month !== undefined && month > now.today.slice(0, 7)) throw invalid("That month hasn't come yet.");
  const range = month === undefined ? weekOf(week, now) : null;
  const kind: ReviewKind = range ? "week" : "month";
  const period = range?.from ?? month!;
  return getDb().transaction((tx) => {
    const placed = range && asked ? placeTasks(range, asked, now) : [];
    const before = savedRow(kind, period);
    const moved = new Set(placed.map(({ taskId }) => taskId));
    const values = { change: change ?? before?.change ?? "", plan: [...(before?.plan ?? []).filter(({ taskId }) => !moved.has(taskId)), ...placed], updatedAt: new Date() };
    const row = before ? tx.update(reviews).set(values).where(eq(reviews.id, before.id)).returning().get() : tx.insert(reviews).values({ kind, period, ...values }).returning().get();
    return toSaved(row);
  });
}

// The page of reviews -------------------------------------------------------------------------------

export type ReviewRow = SavedReview & Range & { /** Of the habits due then. */ percent: number | null };

/** Saved reviews, the latest first. */
export function listReviews(kind?: ReviewKind): ReviewRow[] {
  const now = nowIs();
  const entries = habitsWithLogs();
  return getDb()
    .select()
    .from(reviews)
    .where(kind && eq(reviews.kind, kind))
    .orderBy(desc(reviews.period))
    .all()
    .map((row) => {
      const range = row.kind === "month" ? monthRange(row.period) : { from: row.period, to: addDays(row.period, WEEK - 1) };
      return { ...toSaved(row), ...range, percent: habitPeriod(entries, range, range, now).total.percent };
    })
    .sort((a, b) => b.to.localeCompare(a.to) || a.kind.localeCompare(b.kind));
}

/** The latest week and month there are to review, saved or not. */
export function reviewsDue() {
  const { today, weekStart } = nowIs();
  const week = weekToReview(today, weekStart, currentReviewDay());
  const month = monthToReview(today);
  return { week: { from: week, to: addDays(week, WEEK - 1), saved: savedRow("week", week) !== undefined }, month: { month, saved: savedRow("month", month) !== undefined } };
}
export type ReviewsDue = ReturnType<typeof reviewsDue>;

