// Wrapped (§12): a year, or a month in short, as a few cards with one figure each. Plain rules on what was logged, no AI.
import { addDays, startOfWeek } from "./day";
import { isMonthPeriod, isPeriod } from "./goals";
import { isDone, isPaused, isScheduled, weekMet, weekProgress, type Completion, type DaysOff, type HabitRule, type LogMap } from "./habits";
import type { StatGroup } from "./trading";

const DECEMBER = "12";

/** The latest year there is to look back on: this one from December on. */
export function yearToWrap(today: string): string {
  return today.slice(5, 7) === DECEMBER ? today.slice(0, 4) : String(Number(today.slice(0, 4)) - 1);
}

/** A year opens in December, a month on its first day. */
export function canWrap(period: string, today: string): boolean {
  return isPeriod(period) && period <= (isMonthPeriod(period) ? today.slice(0, 7) : yearToWrap(today));
}

export const wrappedHref = (period: string) => `/grow/wrapped/${period}`;

// Streaks --------------------------------------------------------------------------------------

/** `from` can be before the time asked about: a streak that runs into it counts whole. */
export type Run = { length: number; unit: "day" | "week"; from: string; to: string };

/** The longest streak that was alive between two days, by the same rules as `streaks`, as it stood on the last of them. */
export function longestRun(habit: HabitRule, logs: LogMap, range: { from: string; to: string }, today: string, off: DaysOff = {}, since?: string): Run | null {
  const until = range.to < today ? range.to : today;
  const first = [...logs.keys()].filter((date) => date <= until && isDone(habit, logs.get(date))).sort()[0];
  if (first === undefined) return null;
  let best: Run | null = null;
  let run: Run | null = null;
  const add = (unit: Run["unit"], from: string, to: string) => {
    run = { length: (run?.length ?? 0) + 1, unit, from: run?.from ?? from, to };
    if (to >= range.from && run.length > (best?.length ?? 0)) best = run;
  };

  if (habit.schedule === "weekly") {
    for (let week = startOfWeek(first, off.weekStart); week <= until; week = addDays(week, 7)) {
      const end = addDays(week, 6);
      const progress = weekProgress(habit, logs, week, until, off, since);
      if (weekMet(progress, habit.perWeek)) add("week", week, end < until ? end : until);
      else if (progress.target > 0) run = null;
    }
    return best;
  }
  for (let date = first; date <= until; date = addDays(date, 1)) {
    if (!isScheduled(habit, date)) continue;
    if (isDone(habit, logs.get(date))) add("day", date, date);
    else if (!off.skipped?.has(date) && !isPaused(off.pauses, date)) run = null;
  }
  return best;
}

/** The longer of two in days, whatever they're counted in. */
export const runDays = ({ length, unit }: Pick<Run, "length" | "unit">): number => length * (unit === "week" ? 7 : 1);

// What stood out ---------------------------------------------------------------------------------

export type WrappedMonth = Completion & { month: string; percent: number | null };

/** Ticks due before a month can be compared with another. */
const ENOUGH_DUE = 10;

/** The month with most of its habits kept. null: there are no two months to compare. */
export function bestMonth(months: WrappedMonth[]): WrappedMonth | null {
  const known = months.filter(({ due }) => due >= ENOUGH_DUE);
  if (known.length < 2) return null;
  const [best] = [...known].sort((a, b) => b.percent! - a.percent! || b.done - a.done);
  return best.done > 0 ? best : null;
}

/** The setup that made the most a trade, out of those with enough trades to judge. null: none has, or none made anything. */
export function bestSetup(groups: StatGroup[]): StatGroup | null {
  const [best] = groups.filter(({ key, enough, expectancy }) => key !== "" && enough && (expectancy ?? 0) > 0).sort((a, b) => b.expectancy! - a.expectancy!);
  return best ?? null;
}

/** The lesson he said was still true most often, else the latest. They come latest first. */
export function lessonThatHeld<L extends { stillTrueCount: number }>(lessons: L[]): L | null {
  return lessons.reduce<L | null>((held, lesson) => (held === null || lesson.stillTrueCount > held.stillTrueCount ? lesson : held), null);
}

// The cards ----------------------------------------------------------------------------------------

export const WRAPPED_CARDS = ["total", "best_month", "streak", "workouts", "goals", "trading", "money", "media", "lessons", "rings"] as const;
export type WrappedCard = (typeof WRAPPED_CARDS)[number];

/** A month has room for one of these: the review has the rest. */
const ONE_OF: WrappedCard[] = ["media", "goals", "trading"];

/** The cards to show, in order. One without anything on it is left out. */
export function wrappedCards(period: string, filled: Record<WrappedCard, boolean>): WrappedCard[] {
  const cards = WRAPPED_CARDS.filter((card) => filled[card]);
  if (!isMonthPeriod(period)) return cards;
  const one = ONE_OF.find((card) => filled[card]);
  return cards.filter((card) => card === "total" || card === "streak" || card === "rings" || card === one);
}

const NUMBER = /\d[\d,]*(?:\.\d+)?/;

/** A figure on its way up: "€1,234.50" at half is "€617.25", and "4/8" is "2/8". */
export function partOfFigure(figure: string, part: number): string {
  if (part >= 1) return figure;
  return figure.replace(NUMBER, (number) => {
    const digits = number.split(".")[1]?.length ?? 0;
    return (Number(number.replaceAll(",", "")) * Math.max(0, part)).toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  });
}
