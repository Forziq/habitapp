// Goals (§11): a target for a year or a month, filled from what is logged anyway.
import { monthName } from "./dates";
import { addDays, daysBetween, startOfWeek, type WeekStart } from "./day";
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
  | { type: "pnl"; currency: string; kind: TradingMode }
  /** What came into a money list less what was spent from it. */
  | { type: "saved"; listId: number; currency: Currency }
  /** What reselling and trading made with real money: the money entries that count as profit. listId null: of every list. */
  | { type: "profit"; listId: number | null; currency: Currency }
  | { type: "workout_weeks"; perWeek: number };
export type GoalSourceType = GoalSource["type"];
export const GOAL_SOURCES = ["habits", "tasks", "list", "trades", "pnl", "profit", "saved", "workout_weeks"] as const satisfies readonly GoalSourceType[];

export const SOURCE_NAMES: Record<GoalSourceType, string> = {
  habits: "Habits",
  tasks: "Tasks",
  list: "A task list",
  trades: "Trades logged",
  pnl: "Trading result",
  profit: "Profit",
  saved: "Money saved",
  workout_weeks: "Workout weeks",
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

export const isMonthPeriod = (period: string): boolean => period.length === 7;

export function periodRange(period: string): { from: string; to: string } {
  return isMonthPeriod(period) ? monthRange(period) : { from: `${period}-01-01`, to: `${period}-12-31` };
}

/** "December", "December 2025" or "2026". */
export function periodName(period: string, today: string): string {
  return isMonthPeriod(period) ? monthName(period, today) : period;
}

/** The current month for a month's goal, the current year for a year's. */
export function currentPeriod(period: string, today: string): string {
  return today.slice(0, period.length);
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
  /** Months of a year, weeks of a month. */
  bars: GoalBar[];
};

/** A trading result has none: chasing one would mean trading more to catch up. */
const hasPace = (source: GoalSource): boolean => source.type !== "pnl";

type ProgressInput = { source: GoalSource; period: string; target: number; steps: GoalStep[]; today: string; /** The day it was added. */ added?: string; weekStart?: WeekStart };

export function goalProgress({ source, period, target, steps, today, added, weekStart = "monday" }: ProgressInput): GoalProgress {
  const { from, to } = periodRange(period);
  const value = steps.reduce((sum, step) => sum + step.amount, 0);
  const reached = target > 0 && value >= target;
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
    reachedOn: reached ? reachedOn(steps, target) : null,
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
  } else {
    for (let month = 0; month < 12; month++) ranges.push(monthRange(addMonths(`${period}-01`, month)));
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

/** When an amount gets there at the pace so far, or what a week would have to bring. Null when it's reached, over or not begun. */
export function goalEstimate({ state, value, target, daysLeft }: GoalProgress, period: string, today: string): { by: string } | { perWeek: number } | null {
  if (state !== "open") return null;
  const { from } = periodRange(period);
  const days = daysBetween(from, today) + 1;
  if (days >= ESTIMATE_FROM && value > 0) return { by: addDays(from, Math.ceil((target * days) / value) - 1) };
  return { perWeek: Math.ceil((target - value) / Math.max(1, daysLeft / 7)) };
}

/** What can come back every month or year: not a set of tasks, which is done once. */
export const canRepeat = (source: GoalSource): boolean => source.type !== "tasks";

/** The period after this one, of the same length. */
export const nextPeriod = (period: string): string => (isMonthPeriod(period) ? addMonths(period, 1) : String(Number(period) + 1));

// Words --------------------------------------------------------------------------------------

/** "2 behind", "On pace", "Done", "Ended at 9 of 12". */
export function goalStanding({ state, behind, value, target, pace }: GoalProgress, source: GoalSource): string {
  if (state === "done") return "Done";
  if (state === "ahead") return "Not started yet";
  if (state === "missed") return `Ended at ${goalFigure(value, source)} of ${goalAmount(target, source)}`;
  if (behind > 0) return `${goalAmount(behind, source)} behind`;
  return pace === null ? "In progress" : "On pace";
}

/** "9/12", or "41%" for money and for figures too long to stand at the end of a row. */
export function goalShort({ value, target, part }: GoalProgress, source: GoalSource): string {
  const fraction = `${value.toLocaleString("en-GB")}/${target.toLocaleString("en-GB")}`;
  return goalCurrency(source) === null && fraction.length <= 7 ? fraction : `${Math.floor(part * 100)}%`;
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** "10 days left", "Last day", "Starts in 9 days", "Finished 12 days early". null: nothing worth saying. */
export function goalTime({ state, daysLeft, reachedOn }: GoalProgress, period: string, today: string): string | null {
  const { from, to } = periodRange(period);
  if (state === "ahead") return `Starts in ${days(daysBetween(today, from))}`;
  if (state === "open") return daysLeft === 1 ? "Last day" : `${days(daysLeft)} left`;
  if (state === "missed" || reachedOn === null) return null;
  const early = daysBetween(reachedOn, to);
  return early > 0 ? `Finished ${days(early)} early` : "Finished on the last day";
}
