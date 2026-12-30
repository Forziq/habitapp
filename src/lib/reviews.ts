// The weekly, monthly and quarterly reviews: which one is due, and what stands out. Plain rules on what was logged, no AI.
import { addDays, daysBetween, startOfWeek, weekdayIndex, type WeekStart } from "./day";
import { monthName } from "./dates";
import type { HabitDay } from "./habits";
import { addMonths, monthRange } from "./money";

export const REVIEW_KINDS = ["week", "month", "quarter"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

export type PlannedTask = { taskId: number; date: string };

export const CHANGE_MAX = 200;
export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Which review is due --------------------------------------------------------------------------

/** A review day this late in the week looks back on the week it's in; an earlier one on the week before. */
const LATE_IN_WEEK = 4;
/** The month's review can be done from this many days before it ends. */
const LAST_DAYS = 2;

/** The first day of the latest week there is to review. */
export function weekToReview(today: string, weekStart: WeekStart, reviewDay: number): string {
  const start = startOfWeek(today, weekStart);
  const place = (reviewDay - weekdayIndex(start) + 7) % 7;
  return place >= LATE_IN_WEEK && daysBetween(start, today) >= place ? start : addDays(start, -7);
}

export function monthToReview(today: string): string {
  const month = today.slice(0, 7);
  return daysBetween(today, monthRange(month).to) < LAST_DAYS ? month : addMonths(month, -1);
}

// The quarter --------------------------------------------------------------------------------------

/** What to say to Claude: the quarter's review is done in a chat. */
export const QUARTER_WORDS = "Do my quarterly review";
/** The first one there is to ask about. */
const FIRST_QUARTER = "2027-Q1";
/** From this many days before a quarter begins, its review is the one to do. */
const QUARTER_AHEAD = 14;
const MONTHS = 3;
export const QUESTION_MAX = 200;
export const QUESTIONS_MAX = 20;
export const ANSWER_MAX = 4000;

export const isQuarter = (value: string): boolean => /^2\d{3}-Q[1-4]$/.test(value);
/** Its first month: "2027-01". */
const quarterStart = (quarter: string): string => `${quarter.slice(0, 4)}-${String((Number(quarter.slice(6)) - 1) * MONTHS + 1).padStart(2, "0")}`;

export const quarterOf = (date: string): string => `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / MONTHS)}`;
export const addQuarters = (quarter: string, count: number): string => quarterOf(addMonths(quarterStart(quarter), count * MONTHS));

export function quarterRange(quarter: string): { from: string; to: string } {
  const first = quarterStart(quarter);
  return { from: `${first}-01`, to: monthRange(addMonths(first, MONTHS - 1)).to };
}

/** The quarter to plan: the one that's running, or the next once this one is nearly over. */
export function quarterToPlan(today: string): string {
  const quarter = quarterOf(today);
  return daysBetween(today, quarterRange(quarter).to) < QUARTER_AHEAD ? addQuarters(quarter, 1) : quarter;
}

/** The quarter whose review is due from its first day on. null: they hadn't begun yet. */
export function dueQuarterOn(today: string): string | null {
  const quarter = quarterOf(today);
  return quarter >= FIRST_QUARTER ? quarter : null;
}

/** January's looks back on the whole year too. */
export const looksBackOnYear = (quarter: string): boolean => quarter.endsWith("Q1");

/** "Q1 2027" */
export const quarterName = (quarter: string): string => `${quarter.slice(5)} ${quarter.slice(0, 4)}`;

/** What a quarter's review looks back on: "October to December", or "October to December, and all of 2026". */
export function lookBackWords(quarter: string): string {
  const { from, to } = quarterRange(addQuarters(quarter, -1));
  const month = (date: string) => monthName(date.slice(0, 7), date);
  return `${month(from)} to ${month(to)}${looksBackOnYear(quarter) ? `, and all of ${from.slice(0, 4)}` : ""}`;
}

export const reviewHref = (kind: ReviewKind, period: string) => `/grow/reviews/${kind}/${period}`;

// Habits ---------------------------------------------------------------------------------------

export type HabitFigure = {
  id: number;
  name: string;
  done: number;
  due: number;
  percent: number | null;
  /** In the week or month before. */
  before: number | null;
};

const KEPT_WELL = 80;
const SLIPPED_BY = 20;
const SHOWN = 3;

/** The habits kept best, and those that fell furthest behind the time before. A habit is never in both. */
export function standouts<H extends HabitFigure>(habits: H[]): { best: H[]; slipping: H[] } {
  const drop = (habit: H) => (habit.percent === null || habit.before === null ? 0 : habit.before - habit.percent);
  const slipping = habits.filter((habit) => drop(habit) >= SLIPPED_BY).sort((a, b) => drop(b) - drop(a));
  const best = habits.filter((habit) => (habit.percent ?? 0) >= KEPT_WELL && !slipping.includes(habit)).sort((a, b) => b.percent! - a.percent! || b.due - a.due);
  return { best: best.slice(0, SHOWN), slipping: slipping.slice(0, SHOWN) };
}

const MISSES = 3;
const MISSED_SHARE = 0.75;
/** Missed on more weekdays than this: it isn't about the day. */
const WEEKDAYS_AT_MOST = 2;

/**
 * Weekdays a habit keeps being missed on: at least 3 times, and 3 in every 4 it was due. A day still
 * open isn't missed. "most": it's missed on most weekdays, so none of them stands out.
 */
export function missedWeekdays(days: HabitDay[], today: string): { weekday: number; missed: number; due: number }[] | "most" {
  const found = WEEKDAY_NAMES.map((_, weekday) => {
    const due = days.filter((day) => day.scheduled && weekdayIndex(day.date) === weekday && (day.date < today || day.state === "done"));
    return { weekday, missed: due.filter((day) => day.state !== "done").length, due: due.length };
  }).filter(({ missed, due }) => missed >= MISSES && missed / due >= MISSED_SHARE);
  return found.length > WEEKDAYS_AT_MOST ? "most" : found;
}

const WORTH_KEEPING = 3;

/** Streaks that ended on the first due day after a skipped one, between `from` and the end of `days`. */
export function brokenAfterSkip(days: HabitDay[], from: string, today: string): { date: string; streak: number }[] {
  const broken: { date: string; streak: number }[] = [];
  let streak = 0;
  let skipped = false;
  for (const day of days) {
    if (day.state === "skipped") skipped = true;
    else if (day.scheduled && day.state === "done") {
      streak += 1;
      skipped = false;
    } else if (day.scheduled && day.date < today) {
      if (skipped && streak >= WORTH_KEEPING && day.date >= from) broken.push({ date: day.date, streak });
      streak = 0;
      skipped = false;
    }
  }
  return broken;
}

// Patterns -------------------------------------------------------------------------------------

export const PATTERN_KINDS = ["weekday", "most_days", "after_skip", "pushed_back", "short_nights", "low_mood", "spending"] as const;

/** Something that keeps happening: a finding, the figures behind it and where to look. */
export type Pattern = { kind: (typeof PATTERN_KINDS)[number]; title: string; detail: string; href: string | null };

export type PatternHabit = { id: number; name: string; /** From long enough before the time reviewed to know its streaks. */ days: HabitDay[] };

/** `from`: the first day a broken streak counts from. `since`: the first day that misses are counted from. */
export function habitPatterns(habits: PatternHabit[], { since, from, today }: { since: string; from: string; today: string }): Pattern[] {
  return habits.flatMap(({ id, name, days }) => {
    const href = `/habits/${id}`;
    const missed = missedWeekdays(days.filter((day) => day.date >= since), today);
    const patterns: Pattern[] =
      missed === "most"
        ? [{ kind: "most_days", title: `${name}: missed most days`, detail: "Not one weekday, but nearly all of them", href }]
        : missed.map(({ weekday, missed: times, due }) => ({ kind: "weekday", title: `${name}: missed on ${WEEKDAY_NAMES[weekday]}s`, detail: `${times} of the last ${due}`, href }));
    const breaks = brokenAfterSkip(days, from, today);
    if (breaks.length > 0) {
      const { streak } = breaks[breaks.length - 1];
      patterns.push({ kind: "after_skip", title: `${name}: stopped after a skipped day`, detail: breaks.length > 1 ? `${breaks.length} times` : `A streak of ${streak} ended there`, href });
    }
    return patterns;
  });
}

/** A task put off this often keeps being put off. */
export const PUSHED_OFTEN = 3;

export function pushedPatterns(tasks: { title: string; times: number }[]): Pattern[] {
  return tasks
    .filter(({ times }) => times >= PUSHED_OFTEN)
    .sort((a, b) => b.times - a.times)
    .map(({ title, times }) => ({ kind: "pushed_back", title: `Put off ${times} times`, detail: title, href: "/tasks/today" }));
}

const SHORT_NIGHT = 6 * 60;
const NIGHTS = 4;
const POINTS_APART = 15;

/** Habits kept on days after a short night, against the other days. null: too few days, or no difference. */
export function sleepPattern(days: { sleepMinutes: number | null; estimated?: boolean; done: number; due: number }[]): Pattern | null {
  const known = days.filter((day) => day.sleepMinutes !== null && day.due > 0);
  const kept = (some: typeof known) => Math.round((some.reduce((sum, day) => sum + day.done, 0) / some.reduce((sum, day) => sum + day.due, 0)) * 100);
  const short = known.filter((day) => day.sleepMinutes! < SHORT_NIGHT);
  const other = known.filter((day) => day.sleepMinutes! >= SHORT_NIGHT);
  if (short.length < NIGHTS || other.length < NIGHTS || kept(other) - kept(short) < POINTS_APART) return null;
  return { kind: "short_nights", title: "Fewer habits after short nights", detail: `${kept(short)}% after under ${known.some((day) => day.estimated) ? "about " : ""}6 hours, ${kept(other)}% after the rest`, href: "/track/sleep" };
}

export type MoodRules = { mood: number; /** Trades with a rule marked. */ marked: number; broken: number };
const LOW_MOOD = 2;
const MARKED = 5;
const MOOD_APART = 20;

/** Rules broken on low-mood days, against the others. */
export function moodPattern(moods: MoodRules[]): Pattern | null {
  const total = (some: MoodRules[]) => some.reduce((sum, one) => ({ marked: sum.marked + one.marked, broken: sum.broken + one.broken }), { marked: 0, broken: 0 });
  const low = total(moods.filter(({ mood }) => mood <= LOW_MOOD));
  const rest = total(moods.filter(({ mood }) => mood > LOW_MOOD));
  const share = ({ marked, broken }: typeof low) => Math.round((broken / marked) * 100);
  if (low.marked < MARKED || rest.marked < MARKED || share(low) - share(rest) < MOOD_APART) return null;
  return { kind: "low_mood", title: "More rules broken in a low mood", detail: `${share(low)}% of trades broke one, ${share(rest)}% on other days`, href: "/track/trading" };
}

const MORE_MINOR = 2000;
const MORE_TIMES = 1.5;

/** The category that grew the most on the month before, if it grew a lot. */
export function spendingPattern(categories: { name: string; minor: number; before: number | null }[], money: (minor: number) => string, month: string): Pattern | null {
  const [most] = categories
    .filter((one) => one.before !== null && one.before > 0 && one.minor - one.before >= MORE_MINOR && one.minor >= one.before * MORE_TIMES)
    .sort((a, b) => b.minor - b.before! - (a.minor - a.before!));
  return most ? { kind: "spending", title: `More on ${most.name.toLowerCase()}`, detail: `${money(most.minor)}, ${money(most.before!)} the month before`, href: `/track/money?month=${month}` } : null;
}

/** In and out for each week of a month: a week that starts in the month before counts from the 1st. */
export function moneyWeeks(entries: { date: string; kind: "expense" | "income"; amountMinor: number }[], month: string, weekStart: WeekStart): { from: string; expense: number; income: number }[] {
  const { from, to } = monthRange(month);
  const weeks: { from: string; expense: number; income: number }[] = [];
  for (let week = startOfWeek(from, weekStart); week <= to; week = addDays(week, 7)) {
    const own = entries.filter(({ date }) => from <= date && date <= to && week <= date && date < addDays(week, 7));
    const sum = (kind: "expense" | "income") => own.reduce((total, entry) => (entry.kind === kind ? total + entry.amountMinor : total), 0);
    weeks.push({ from: week < from ? from : week, expense: sum("expense"), income: sum("income") });
  }
  return weeks;
}
