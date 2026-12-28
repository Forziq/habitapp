import { addDays, daysBetween, startOfWeek, weekdayIndex, type WeekStart } from "./day";

/** A check-in note is one short line. */
export const NOTE_MAX_LENGTH = 140;

export const HABIT_TYPES = ["check", "count", "duration", "quit"] as const;
export const SCHEDULES = ["daily", "weekdays", "weekly"] as const;

export type HabitRule = {
  /** duration: minutes towards a target. quit: no ticks, only slips. */
  type: (typeof HABIT_TYPES)[number];
  target: number;
  /** weekly: any days, perWeek of them each week. */
  schedule: (typeof SCHEDULES)[number];
  /** Bit 0 = Monday … bit 6 = Sunday. */
  weekdays: number;
  perWeek?: number;
};

/** date → logged value */
export type LogMap = ReadonlyMap<string, number>;

/** A stretch of days off, both ends included. */
export type Pause = { from: string; to: string };

/** Days that neither count nor break a streak, and how weeks are cut. */
export type DaysOff = { skipped?: ReadonlySet<string>; pauses?: readonly Pause[]; weekStart?: WeekStart };

export const ALL_WEEKDAYS = 0b1111111;

/** Due on that day. Never for "times a week" habits, which can be done on any day, or quit habits. */
export function isScheduled(habit: HabitRule, date: string): boolean {
  if (habit.type === "quit" || habit.schedule === "weekly") return false;
  if (habit.schedule === "daily") return true;
  return (habit.weekdays & (1 << weekdayIndex(date))) !== 0;
}

export function isDone(habit: Pick<HabitRule, "type" | "target">, value: number | undefined): boolean {
  if (value === undefined || habit.type === "quit") return false;
  return habit.type === "check" ? value >= 1 : value >= Math.max(1, habit.target);
}

export function isPaused(pauses: readonly Pause[] | undefined, date: string): boolean {
  return pauses?.some((p) => p.from <= date && date <= p.to) ?? false;
}

/** Why a day is let off, if it is. */
function dayOff(off: DaysOff, date: string): "skipped" | "paused" | null {
  if (off.skipped?.has(date)) return "skipped";
  return isPaused(off.pauses, date) ? "paused" : null;
}

export type Streaks = { current: number; best: number };

/**
 * Streaks count scheduled days only (weeks for "times a week" habits). Unscheduled and skipped days
 * neither add to nor break a streak. A paused day never breaks one, and adds to it if it was done
 * anyway. Today, if not done yet, doesn't break the current streak, nor does the week of today.
 */
export function streaks(habit: HabitRule, logs: LogMap, today: string, off: DaysOff = {}, since?: string): Streaks {
  const doneDates = [...logs.keys()]
    .filter((d) => d <= today && isDone(habit, logs.get(d)))
    .sort();
  if (doneDates.length === 0 || !hasScheduledDay(habit)) return { current: 0, best: 0 };
  if (habit.schedule === "weekly") return weeklyStreaks(habit, logs, doneDates[0], today, off, since);

  let best = 0;
  let run = 0;
  for (let d = doneDates[0]; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(habit, d)) continue;
    if (isDone(habit, logs.get(d))) {
      run += 1;
      best = Math.max(best, run);
    } else if (d !== today && !dayOff(off, d)) {
      run = 0;
    }
  }
  // After the loop, run is the streak still alive at today.
  return { current: run, best };
}

/** Weeks that met their minimum in a row. Extra ticks never hurt; the week of today only adds once it's met. */
function weeklyStreaks(habit: HabitRule, logs: LogMap, first: string, today: string, off: DaysOff, since?: string): Streaks {
  let best = 0;
  let run = 0;
  for (let from = startOfWeek(first, off.weekStart); from <= today; from = addDays(from, 7)) {
    const week = weekProgress(habit, logs, from, today, off, since);
    if (weekMet(week, habit.perWeek)) {
      run += 1;
      best = Math.max(best, run);
    } else if (week.target > 0 && addDays(from, 6) < today) {
      run = 0;
    }
  }
  return { current: run, best };
}

function hasScheduledDay(habit: HabitRule): boolean {
  if (habit.type === "quit") return false;
  return habit.schedule !== "weekdays" || (habit.weekdays & ALL_WEEKDAYS) !== 0;
}

export function skipsInWeek(skipped: ReadonlySet<string>, weekFrom: string): number {
  const to = addDays(weekFrom, 6);
  return [...skipped].filter((d) => weekFrom <= d && d <= to).length;
}

/** Only habits ticked once, every day, can share a streak. */
export function canShareStreak({ type, schedule }: Pick<HabitRule, "type" | "schedule">): boolean {
  return type === "check" && schedule === "daily";
}

export type LinkedHabit = { logs: LogMap; skipped: ReadonlySet<string>; pauses: readonly Pause[]; /** Its first day. */ since: string };

/**
 * Linked habits as one: done on a day when any of them was, and let off on a day when every one that
 * had begun by then was skipped or paused.
 */
export function shareDays(linked: readonly LinkedHabit[]): { logs: Map<string, number>; skipped: Set<string>; pauses: Pause[] } {
  const logs = new Map<string, number>();
  const maybeOff = new Set<string>();
  for (const { logs: own, skipped, pauses } of linked) {
    for (const [date, value] of own) logs.set(date, Math.max(value, logs.get(date) ?? 0));
    for (const date of skipped) maybeOff.add(date);
    for (const { from, to } of pauses) for (let date = from; date <= to; date = addDays(date, 1)) maybeOff.add(date);
  }
  const skippedDays = new Set<string>();
  const pausedDays: Pause[] = [];
  for (const date of [...maybeOff].sort()) {
    const begun = linked.filter(({ since }) => since <= date).map((one) => dayOff(one, date));
    if (begun.length === 0 || begun.includes(null)) continue;
    if (begun.includes("skipped")) skippedDays.add(date);
    else pausedDays.push({ from: date, to: date });
  }
  return { logs, skipped: skippedDays, pauses: pausedDays };
}

type TodayHabit = { id: number; streakGroup: number | null; dueToday: boolean; doneToday: boolean };

/** The habits that count today, linked ones together: any of them does for all. */
export function countedToday<H extends TodayHabit>(habits: readonly H[]): H[][] {
  const groups = new Map<string, H[]>();
  for (const habit of habits) {
    if (!habit.dueToday && !habit.doneToday) continue;
    const key = habit.streakGroup === null ? `habit-${habit.id}` : `group-${habit.streakGroup}`;
    groups.set(key, [...(groups.get(key) ?? []), habit]);
  }
  return [...groups.values()];
}

/** Today's habits done and due, linked ones counted once. */
export function todayCount(habits: readonly TodayHabit[]): Completion {
  const counted = countedToday(habits);
  return { done: counted.filter((group) => group.some((habit) => habit.doneToday)).length, due: counted.length };
}

/** A habit it shares its streak with is done today, so this one can wait. */
export function notNeededToday({ linkedDoneToday, doneToday }: { linkedDoneToday: boolean; doneToday: boolean }): boolean {
  return linkedDoneToday && !doneToday;
}

type LinkedToday = TodayHabit & { linkedDoneToday: boolean; skippedToday: boolean; pausedUntil: string | null; currentStreak: number };

/** After a tick on one habit: the others that share its streak have the same streak, and none of them is due once one is done. */
export function relinkToday<H extends LinkedToday>(habits: H[], ticked: H): H[] {
  if (ticked.streakGroup === null) return habits;
  const group = habits.filter((habit) => habit.streakGroup === ticked.streakGroup);
  return habits.map((habit) => {
    if (!group.includes(habit)) return habit;
    const linkedDoneToday = group.some((one) => one.id !== habit.id && one.doneToday);
    const open = !habit.skippedToday && habit.pausedUntil === null;
    return { ...habit, linkedDoneToday, dueToday: open && !notNeededToday({ linkedDoneToday, doneToday: habit.doneToday }), currentStreak: ticked.currentStreak };
  });
}

/** What "Shares its streak with" offers: a habit on its own, or a group to join, by the id of its first habit. */
export type LinkChoice = { id: number; label: string };

export function linkChoices(habits: readonly (Pick<HabitRule, "type" | "schedule"> & { id: number; name: string; archived: boolean; streakGroup: number | null })[], exceptId?: number): LinkChoice[] {
  const open = habits.filter((habit) => habit.id !== exceptId && !habit.archived && canShareStreak(habit));
  return open.flatMap((habit, index) => {
    const group = habit.streakGroup === null ? [habit] : open.filter((one) => one.streakGroup === habit.streakGroup);
    return open.indexOf(group[0]) === index ? [{ id: habit.id, label: group.map(({ name }) => name).join(" and ") }] : [];
  });
}

/** "Work on trading or Work on QuotePaid": linked habits, where doing one is enough. */
export const eitherOf = (habits: readonly { name: string }[]): string => habits.map(({ name }) => name).join(" or ");

export type WeekProgress = { done: number; target: number };

/**
 * Days done in the week starting `weekFrom` (up to today), and the week's target: perWeek, less
 * each skip, and never more than the days that weren't paused. A target of 0 asks for nothing.
 */
export function weekProgress(habit: HabitRule, logs: LogMap, weekFrom: string, today: string, off: DaysOff = {}, since?: string): WeekProgress {
  let done = 0;
  let open = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekFrom, i);
    if (date <= today && isDone(habit, logs.get(date))) done += 1;
    if (!isPaused(off.pauses, date) && (since === undefined || date >= since)) open += 1;
  }
  const skips = off.skipped ? skipsInWeek(off.skipped, weekFrom) : 0;
  return { done, target: Math.max(0, Math.min((habit.perWeek ?? 1) - skips, open)) };
}

/** The week adds to the streak. One that asked for nothing, such as a paused one, does so when the habit was kept up in full. */
export function weekMet({ done, target }: WeekProgress, perWeek = 1): boolean {
  return done >= (target || perWeek);
}

/**
 * Where a "times a week" habit stands today. open: shown with the other habits ("1 of 3 this week").
 * must: the days left equal the ticks still needed, so it's due today. met: the minimum was
 * reached before today, so any tick today is a bonus.
 */
export type WeekStanding = WeekProgress & {
  /** Ticks still needed, not counting today's. */
  needed: number;
  /** Days from today to the end of the week that can still be ticked: not paused or skipped. */
  daysLeft: number;
  state: "open" | "must" | "met";
};

/** Today's tick is left out of `needed`, so ticking a must day keeps it a must rather than turning it into a bonus. */
export function weekStanding(habit: HabitRule, logs: LogMap, today: string, off: DaysOff = {}, since?: string): WeekStanding {
  const weekFrom = startOfWeek(today, off.weekStart);
  const progress = weekProgress(habit, logs, weekFrom, today, off, since);
  const doneBefore = progress.done - (isDone(habit, logs.get(today)) ? 1 : 0);
  const needed = Math.max(0, progress.target - doneBefore);
  let daysLeft = 0;
  for (let date = today; date <= addDays(weekFrom, 6); date = addDays(date, 1)) {
    if (!dayOff(off, date)) daysLeft += 1;
  }
  const state = needed === 0 ? "met" : needed >= daysLeft ? "must" : "open";
  return { ...progress, needed, daysLeft, state };
}

/**
 * What ticking today (step 1) or unticking it (−1) adds to the streak, and to both the ticks made and
 * the ticks due. A day that isn't due adds nothing, and a paused one only to the streak; a "times a week" habit
 * only on the tick that meets its minimum.
 */
export function tickAdds(
  { scheduledToday, weekProgress: week, perWeek, linkedDoneToday = false, pausedUntil = null }: { scheduledToday: boolean; weekProgress: WeekProgress | null; perWeek?: number; linkedDoneToday?: boolean; pausedUntil?: string | null },
  step: number,
): { streak: number; ticks: number } {
  // A shared streak already has today once a linked habit is done.
  if (!week) return scheduledToday ? { streak: linkedDoneToday ? 0 : step, ticks: pausedUntil ? 0 : step } : { streak: 0, ticks: 0 };
  const met = Number(weekMet({ ...week, done: week.done + step }, perWeek)) - Number(weekMet(week, perWeek));
  return { streak: met, ticks: week.target && met * week.target };
}

/**
 * off: not due that day, still to come, or before the habit existed. covered: not done, but a habit
 * it shares its streak with was.
 */
export type DayState = "done" | "part" | "skipped" | "paused" | "missed" | "covered" | "off";

export type HabitDay = { date: string; value: number; scheduled: boolean; state: DayState; note?: string };

/** The state of a day that has been reached. Ticking a day that wasn't due still counts as done. */
export function dayState(habit: HabitRule, value: number, scheduled: boolean, letOff: "skipped" | "paused" | null = null): DayState {
  if (isDone(habit, value)) return "done";
  if (value > 0) return "part";
  if (letOff) return letOff;
  return scheduled ? "missed" : "off";
}

/** The first day that counts for a habit: the day it was added, or its first log if that's earlier. */
export function firstDay(createdOn: string, logs: LogMap): string {
  return [...logs.keys()].reduce((first, date) => (date < first ? date : first), createdOn);
}

/**
 * Every day from `from` to `to`, oldest first. `since` is the habit's first day. Skipped and paused
 * days aren't due. Pauses still to come show too.
 */
export function habitDays(habit: HabitRule, logs: LogMap, from: string, to: string, today: string, since: string, off: DaysOff = {}): HabitDay[] {
  const days: HabitDay[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const value = logs.get(date) ?? 0;
    const letOff = dayOff(off, date);
    const scheduled = isScheduled(habit, date) && date >= since && !letOff;
    const state = date > today ? (letOff === "paused" ? "paused" : "off") : dayState(habit, value, scheduled, letOff);
    days.push({ date, value, scheduled, state });
  }
  return days;
}

/** The last `weeks` weeks (oldest first), seven days each. The last one contains today, so it may end with days to come. */
export function historyWeeks(habit: HabitRule, logs: LogMap, today: string, since: string, weekStart: WeekStart, weeks = 12, off: DaysOff = {}): HabitDay[][] {
  const first = addDays(startOfWeek(today, weekStart), -7 * (weeks - 1));
  const days = habitDays(habit, logs, first, addDays(first, weeks * 7 - 1), today, since, off);
  return Array.from({ length: weeks }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

export type Completion = { done: number; due: number };

/** Ticks made out of ticks due. Today only counts once it's done: an open day isn't a missed one. */
export function completion(days: HabitDay[], today: string): Completion {
  const due = days.filter((d) => d.scheduled && (d.date < today || (d.date === today && d.state === "done")));
  return { done: due.filter((d) => d.state === "done").length, due: due.length };
}

/**
 * Completion of a "times a week" habit over the weeks that start between `from` and `to`: each
 * week that has ended is due its target; the week of today only once it's met.
 */
export function weeklyCompletion(habit: HabitRule, logs: LogMap, from: string, to: string, today: string, since: string, off: DaysOff = {}): Completion {
  let done = 0;
  let due = 0;
  for (let week = startOfWeek(from, off.weekStart); week <= to && week <= today; week = addDays(week, 7)) {
    if (week < from) continue;
    const progress = weekProgress(habit, logs, week, today, off, since);
    const met = Math.min(progress.done, progress.target);
    if (addDays(week, 6) < today || met === progress.target) {
      done += met;
      due += progress.target;
    }
  }
  return { done, due };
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
export function scheduleLabel({ schedule, weekdays, perWeek = 1 }: Pick<HabitRule, "schedule" | "weekdays" | "perWeek">): string {
  if (schedule === "weekly") return perWeek === 1 ? "Once a week" : perWeek === 2 ? "Twice a week" : `${perWeek} times a week`;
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

export type QuitRuns = { current: number; best: number };

/** Days since the last slip (or since the start), and the longest stretch between slips. */
export function quitRuns(slipDays: readonly string[], since: string, today: string): QuitRuns {
  const slips = [...new Set(slipDays)].filter((d) => d <= today).sort();
  let best = 0;
  let previous = slips.length > 0 && slips[0] < since ? slips[0] : since;
  for (const day of slips) {
    best = Math.max(best, daysBetween(previous, day));
    previous = day;
  }
  const current = Math.max(0, daysBetween(previous, today));
  return { current, best: Math.max(best, current) };
}

/** Slips in each of the last `weeks` weeks, oldest first, the week of today last. */
export function slipsPerWeek(slipDays: readonly string[], today: string, weekStart: WeekStart, weeks = 12): { from: string; slips: number }[] {
  const last = startOfWeek(today, weekStart);
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(last, -7 * (weeks - 1 - i));
    const to = addDays(from, 6);
    return { from, slips: slipDays.filter((d) => from <= d && d <= to).length };
  });
}

/** "8 glasses", "30 min", or "" for habits that tick once. */
export function targetLabel({ type, target, unit }: Pick<HabitRule, "type" | "target"> & { unit: string | null }): string {
  if (type === "duration") return `${target.toLocaleString("en-GB")} min`;
  if (type !== "count") return "";
  return `${target.toLocaleString("en-GB")}${unit ? ` ${unit}` : ""}`;
}

export const TYPE_NAMES: Record<HabitRule["type"], string> = { check: "Tick once", count: "Count", duration: "Timed", quit: "Quit" };

/** "4 days", "1 week": a streak with its unit. */
export function streakText(value: number, unit: "day" | "week"): string {
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

/**
 * The digits of a figure that went up. `before` is what stood in that place ("" if nothing did), or null
 * where nothing changed: 12 to 13 changes the 3 only, 19 to 20 both.
 */
export function changedDigits(from: number, to: number): { digit: string; before: string | null }[] {
  const digits = String(to);
  const old = String(from).padStart(digits.length);
  return [...digits].map((digit, place) => ({ digit, before: old[place] === digit ? null : old[place].trim() }));
}

/** "1 of 3 this week", "Must do today · 1 of 3 this week" or "3 of 3 this week · bonus". A paused week asks for nothing: "1 this week". */
export function weekText({ done, target, state }: Pick<WeekStanding, "done" | "target" | "state">, doneToday: boolean): string {
  if (target === 0) return `${done} this week`;
  const count = `${done} of ${target} this week`;
  if (state === "met") return `${count} · bonus`;
  return state === "must" && !doneToday ? `Must do today · ${count}` : count;
}
