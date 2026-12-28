// Goals (§11): a target for a year or a month, filled from what is logged anyway.
import { monthName } from "./dates";
import { addDays, daysBetween, monthsBetween, startOfWeek, type WeekStart } from "./day";
import { addMonths, isMonth, monthRange, type Currency } from "./money";
import { shortMoney } from "./prop-firm";
import { formatPnl, formatSol, minorPerUnit, SOL_CURRENCY, type TradingMode, type TradingSide } from "./trading";

/** What fills a goal. Amounts of pnl and saved are in minor units, everything else is counted. */
export type GoalSource =
  | { type: "habits"; habitIds: number[] }
  | { type: "tasks"; taskIds: number[] }
  /** Tasks ticked off in one list. */
  | { type: "list"; listId: number }
  /** side null: futures, forex and Solana together. */
  | { type: "trades"; side: TradingSide | null; kind: TradingMode }
  /** Futures and forex trades with every rule kept that he had on their day. */
  | { type: "rules_kept"; kind: TradingMode }
  | { type: "pnl"; currency: string; kind: TradingMode }
  /** What came into a money list less what was spent from it. */
  | { type: "saved"; listId: number; currency: Currency }
  /** What reselling and trading made with real money: the money entries that count as profit. listId null: of every list. */
  | { type: "profit"; listId: number | null; currency: Currency }
  | { type: "workout_weeks"; perWeek: number }
  /** Milestones Egor ticks and the smaller goals that are part of it. Only for a long goal. */
  | { type: "steps" };
export type GoalSourceType = GoalSource["type"];
export const GOAL_SOURCES = ["habits", "tasks", "list", "trades", "rules_kept", "pnl", "profit", "saved", "workout_weeks", "steps"] as const satisfies readonly GoalSourceType[];

export const SOURCE_NAMES: Record<GoalSourceType, string> = {
  habits: "Habits",
  tasks: "Tasks",
  list: "A task list",
  trades: "Trades logged",
  rules_kept: "Trades by the rules",
  pnl: "Trading result",
  profit: "Profit",
  saved: "Money saved",
  workout_weeks: "Workout weeks",
  steps: "Its own steps",
};

export const DEFAULT_WORKOUTS_A_WEEK = 3;

export const goalHref = (id: number) => `/grow/goals/${id}`;

/** Filled from what futures and forex trades came to, so it's out of sight while the trading results are. */
export const followsLock = (source: GoalSource): boolean => source.type === "pnl" && source.currency !== SOL_CURRENCY;

/** The currency a goal is measured in. null: it counts things. */
export function goalCurrency(source: GoalSource): string | null {
  return source.type === "pnl" || source.type === "profit" || source.type === "saved" ? source.currency : null;
}

/** "9", "€412" or "+$120.50": an amount the way its goal counts. */
export function goalFigure(amount: number, source: GoalSource): string {
  if (source.type === "pnl") return formatPnl(amount, source.currency).replace(/\.00$/, "");
  if (source.type === "saved" || source.type === "profit") return shortMoney(amount, source.currency);
  return amount.toLocaleString("en-GB");
}

/** The same without a sign, for a target or a distance. */
export function goalAmount(amount: number, source: GoalSource): string {
  if (source.type === "pnl") return source.currency === SOL_CURRENCY ? formatSol(amount / minorPerUnit(SOL_CURRENCY)) : shortMoney(amount, source.currency);
  return goalFigure(amount, source);
}

// Periods ------------------------------------------------------------------------------------

/** "2026" or "2026-12". */
export function isPeriod(value: string): boolean {
  return /^2\d{3}$/.test(value) || isMonth(value);
}

export type PeriodKind = "month" | "year" | "long";

/** A long one has its first and last month: "2026-12/2029-06". */
export const periodKind = (period: string): PeriodKind => (period.includes("/") ? "long" : period.length === 4 ? "year" : "month");
export const isMonthPeriod = (period: string): boolean => periodKind(period) === "month";

export const LONG_MONTHS = { least: 12, most: 120 } as const;

/** Both ends of a long period, and how many months it has. */
export function longParts(period: string): { first: string; last: string; months: number } {
  const [first, last] = period.split("/");
  const at = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  return { first, last, months: at(last) - at(first) + 1 };
}
export const longPeriod = (first: string, last: string): string => `${first}/${last}`;

/** Any time a goal can be for: a month, a year, or from one month to another. */
export function isGoalPeriod(value: string): boolean {
  if (isPeriod(value)) return true;
  const [first, last, ...rest] = value.split("/");
  if (rest.length > 0 || !isMonth(first) || !isMonth(last)) return false;
  const { months } = longParts(value);
  return months >= LONG_MONTHS.least && months <= LONG_MONTHS.most;
}

const RANK: Record<PeriodKind, number> = { month: 0, year: 1, long: 2 };

/** Whether a goal for one time can be part of a goal for another: a longer one that all of it is in. */
export function fitsIn(period: string, parent: string): boolean {
  const [own, whole] = [periodRange(period), periodRange(parent)];
  return RANK[periodKind(period)] < RANK[periodKind(parent)] && whole.from <= own.from && own.to <= whole.to;
}

export function periodRange(period: string): { from: string; to: string } {
  if (periodKind(period) === "long") {
    const { first, last } = longParts(period);
    return { from: monthRange(first).from, to: monthRange(last).to };
  }
  return isMonthPeriod(period) ? monthRange(period) : { from: `${period}-01-01`, to: `${period}-12-31` };
}

/** "June 2029" */
const monthAndYear = (month: string) => `${monthName(month, month)} ${month.slice(0, 4)}`;

/** "December", "December 2025", "2026" or "December 2026 to June 2029". */
export function periodName(period: string, today: string): string {
  if (periodKind(period) === "long") {
    const { first, last } = longParts(period);
    return `${monthAndYear(first)} to ${monthAndYear(last)}`;
  }
  return isMonthPeriod(period) ? monthName(period, today) : period;
}

/** The current month for a month's goal, the current year for a year's. A long one stays as it is. */
export function currentPeriod(period: string, today: string): string {
  return periodKind(period) === "long" ? period : today.slice(0, period.length);
}

/** The weeks of a period by their first days. A week belongs to the period most of its days are in. */
export function weeksOf(period: string, weekStart: WeekStart): string[] {
  const { from, to } = periodRange(period);
  const weeks: string[] = [];
  for (let week = startOfWeek(from, weekStart); addDays(week, 3) <= to; week = addDays(week, 7)) {
    if (addDays(week, 3) >= from) weeks.push(week);
  }
  return weeks;
}

// Progress -----------------------------------------------------------------------------------

/** One thing that moved a goal: a tick, a finished task, a trade, a payment. */
export type GoalStep = { date: string; amount: number; label: string; href?: string };

export type GoalState = "ahead" | "open" | "done" | "missed";

export type GoalBar = { key: string; from: string; to: string; value: number; current: boolean };

export type GoalProgress = {
  value: number;
  target: number;
  /** 0 to 1. */
  part: number;
  /** ahead: its period hasn't begun. missed: it's over and fell short. */
  state: GoalState;
  /** Where today should be, 0 to 1. null: this goal has no pace. */
  pace: number | null;
  /** Where the pace starts: the period's first day, or the day the goal was added with what it had by then. */
  start: { day: string; value: number };
  /** How much less than the pace, in whole things or whole units of money. 0: on pace. */
  behind: number;
  /** Today included. 0 once the period is over. */
  daysLeft: number;
  /** The day the target was reached for good. */
  reachedOn: string | null;
  /** Months of a year, weeks of a month. Of a long goal months, or years when there would be too many. */
  bars: GoalBar[];
};

/** A trading result has none: chasing one would mean trading more to catch up. */
const hasPace = (source: GoalSource): boolean => source.type !== "pnl" && source.type !== "steps";

type ProgressInput = { source: GoalSource; period: string; target: number; steps: GoalStep[]; today: string; /** The day it was added. */ added?: string; /** For its own steps: the day Egor said it was reached. */ reached?: string | null; weekStart?: WeekStart };

export function goalProgress({ source, period, target, steps, today, added, reached: said = null, weekStart = "monday" }: ProgressInput): GoalProgress {
  const { from, to } = periodRange(period);
  const value = steps.reduce((sum, step) => sum + step.amount, 0);
  // Its own steps are never all there is, so they don't finish a goal by themselves.
  const own = source.type === "steps";
  const reached = own ? said !== null : target > 0 && value >= target;
  const state: GoalState = reached ? "done" : today < from ? "ahead" : today > to ? "missed" : "open";
  // A goal added halfway isn't late for what came before it.
  const day = added !== undefined && from < added && added <= to ? added : from;
  const start = { day, value: steps.reduce((sum, step) => (step.date < day ? sum + step.amount : sum), 0) };
  // Only days that are over: this morning nothing of today is late yet.
  const gone = Math.min(1, Math.max(0, daysBetween(day, today) / (daysBetween(day, to) + 1)));
  const due = start.value + (target - start.value) * gone;
  const pace = hasPace(source) && target > 0 ? Math.min(1, Math.max(0, due / target)) : null;
  const currency = goalCurrency(source);
  const unit = currency === null ? 1 : minorPerUnit(currency);
  const short = state === "open" && pace !== null ? Math.floor((due - value) / unit) * unit : 0;
  return {
    value,
    target,
    part: target > 0 ? Math.min(1, Math.max(0, value / target)) : 0,
    state,
    pace: state === "open" ? pace : null,
    start,
    behind: Math.max(0, short),
    daysLeft: today > to ? 0 : daysBetween(today, to) + 1,
    reachedOn: own ? said : reached ? reachedOn(steps, target) : null,
    bars: barsOf(period, steps, today, weekStart),
  };
}

/** The last time the total went over the target. A total of money can drop under it again. */
function reachedOn(steps: GoalStep[], target: number): string | null {
  let total = 0;
  let day: string | null = null;
  for (const { date, amount } of [...steps].sort((a, b) => a.date.localeCompare(b.date))) {
    total += amount;
    if (total < target) day = null;
    else day ??= date;
  }
  return day;
}

/** Up to here a long goal has a bar for each month. */
const MONTH_BARS = 24;

function barsOf(period: string, steps: GoalStep[], today: string, weekStart: WeekStart): GoalBar[] {
  const { from: first, to: last } = periodRange(period);
  const ranges: { from: string; to: string }[] = [];
  if (isMonthPeriod(period)) {
    // Whole weeks, cut off where the month starts and ends.
    for (let from = first; from <= last; ) {
      const end = addDays(startOfWeek(from, weekStart), 6);
      ranges.push({ from, to: end < last ? end : last });
      from = addDays(end, 1);
    }
  } else if (periodKind(period) === "long" && longParts(period).months > MONTH_BARS) {
    // Calendar years, cut off where the goal starts and ends.
    for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
      ranges.push({ from: `${year}-01-01` < first ? first : `${year}-01-01`, to: `${year}-12-31` > last ? last : `${year}-12-31` });
    }
  } else {
    for (let month = first.slice(0, 7); month <= last.slice(0, 7); month = addMonths(month, 1)) ranges.push(monthRange(month));
  }
  return ranges.map(({ from, to }) => ({
    key: from,
    from,
    to,
    value: steps.reduce((sum, step) => (from <= step.date && step.date <= to ? sum + step.amount : sum), 0),
    current: from <= today && today <= to,
  }));
}

/** Days a pace needs before it says something. */
const ESTIMATE_FROM = 7;

/**
 * When a month's amount gets there at the pace so far, or what a week would have to bring. A year only
 * gets the week: its date can be years away. Null when it's reached, over or not begun, and in the last
 * week, when that would only repeat what is left.
 */
export function goalEstimate({ state, value, target, daysLeft }: GoalProgress, period: string, today: string): { by: string } | { perWeek: number } | null {
  if (state !== "open") return null;
  const { from } = periodRange(period);
  const days = daysBetween(from, today) + 1;
  if (isMonthPeriod(period) && days >= ESTIMATE_FROM && value > 0) return { by: addDays(from, Math.ceil((target * days) / value) - 1) };
  return daysLeft > 7 ? { perWeek: Math.ceil((target - value) / (daysLeft / 7)) } : null;
}

/** What can come back every month or year: not a set of tasks, which is done once. */
export const canRepeat = (source: GoalSource): boolean => source.type !== "tasks" && source.type !== "steps";

/** The period after this one, of the same length. */
export const nextPeriod = (period: string): string => (isMonthPeriod(period) ? addMonths(period, 1) : String(Number(period) + 1));

// Words --------------------------------------------------------------------------------------

/** "2 behind", "On pace", "Done", "Ended at 9 of 12". */
export function goalStanding({ state, behind, value, target, pace }: GoalProgress, source: GoalSource): string {
  if (source.type === "steps") {
    if (state === "done") return "Reached";
    if (state === "missed") return target === 0 ? "Its time is over" : `Ended at ${value} of ${target}`;
    if (target === 0) return "No steps yet";
    return value >= target ? "All steps done" : `${target - value} ${target - value === 1 ? "step" : "steps"} to go`;
  }
  if (state === "done") return "Done";
  if (state === "ahead") return "Not started yet";
  if (state === "missed") return `Ended at ${goalFigure(value, source)} of ${goalAmount(target, source)}`;
  if (behind > 0) return `${goalAmount(behind, source)} behind`;
  return pace === null ? "In progress" : "On pace";
}

/** "9/12", or "41%" for money and for figures too long to stand at the end of a row. */
export function goalShort({ value, target, part }: GoalProgress, source: GoalSource): string {
  if (source.type === "steps") return target === 0 ? "–" : `${value}/${target}`;
  const fraction = `${value.toLocaleString("en-GB")}/${target.toLocaleString("en-GB")}`;
  return goalCurrency(source) === null && fraction.length <= 7 ? fraction : `${Math.floor(part * 100)}%`;
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** From 60 days up in months, and from 12 of them in years: "2 years, 6 months". to: the day after the last. */
function longSpan(from: string, to: string): string {
  if (daysBetween(from, to) < 60) return days(daysBetween(from, to));
  const { months } = monthsBetween(from, to);
  const [years, rest] = [Math.floor(months / 12), months % 12];
  const words = (count: number, one: string) => count > 0 && `${count} ${one}${count === 1 ? "" : "s"}`;
  return [words(years, "year"), words(rest, "month")].filter(Boolean).join(", ");
}

/** "10 days left", "Last day", "Starts in 9 days", "Finished 12 days early". null: nothing worth saying. */
export function goalTime({ state, daysLeft, reachedOn }: GoalProgress, period: string, today: string): string | null {
  const { from, to } = periodRange(period);
  if (periodKind(period) === "long") {
    if (state === "ahead") return `Starts in ${longSpan(today, from)}`;
    if (state === "open") return daysLeft === 1 ? "Last day" : `${longSpan(today, addDays(to, 1))} left`;
    return state === "done" && reachedOn !== null && reachedOn < to ? `Finished ${longSpan(reachedOn, to)} early` : null;
  }
  if (state === "ahead") return `Starts in ${days(daysBetween(today, from))}`;
  if (state === "open") return daysLeft === 1 ? "Last day" : `${days(daysLeft)} left`;
  if (state === "missed" || reachedOn === null) return null;
  const early = daysBetween(reachedOn, to);
  return early > 0 ? `Finished ${days(early)} early` : "Finished on the last day";
}
