import { addDays, daysBetween, startOfWeek, weekdayIndex } from "./day";

// The timetable: classes that repeat every week, and the weeks in which one is off or moved.

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const CLASS_KINDS = ["lecture", "lab", "tutorial", "other"] as const;
export type ClassKind = (typeof CLASS_KINDS)[number];

export const WEEK_RULES = ["all", "odd", "even", "custom"] as const;
export type WeekRule = (typeof WEEK_RULES)[number];

/** Colours that tell modules and calendars apart. The names are what is saved; TONE_NAMES says what they look like. */
export const TONES = ["lagoon", "cobalt", "violet", "berry", "slate"] as const;
export type Tone = (typeof TONES)[number];
export const TONE_NAMES: Record<Tone, string> = { cobalt: "Indigo", violet: "Ochre", berry: "Magenta", lagoon: "Teal", slate: "Grey" };
/** The ones offered for something new, in the order colour-blind eyes tell them apart. */
export const TONE_CHOICES = ["cobalt", "violet", "berry", "lagoon"] as const satisfies readonly Tone[];

/** The highest week number a term can have. */
export const MAX_WEEK = 53;

export type ClassSchedule = {
  id: number;
  weekday: Weekday;
  /** HH:MM */
  start: string;
  end: string;
  room: string;
  validFrom: string;
  /** null: no end date. */
  validUntil: string | null;
  /** Any day of week 1. Odd, even and set weeks count from it. */
  weekOne: string;
  weekRule: WeekRule;
  /** The week numbers of a custom rule. */
  weeks: number[];
  /** Days it's never on, e.g. a bank holiday. */
  excludedDates: string[];
};

/** One week that differs. For a moved class null means "as usual". */
export type ClassException = {
  seriesId: number;
  /** The day it would have been on. */
  date: string;
  kind: "cancelled" | "moved";
  newDate: string | null;
  newStart: string | null;
  newEnd: string | null;
  newRoom: string | null;
};

export type ClassStatus = "on" | "moved" | "cancelled";

export type Occurrence<S extends ClassSchedule = ClassSchedule> = {
  series: S;
  /** The day the timetable says. */
  plannedDate: string;
  /** The day it's really on. */
  date: string;
  start: string;
  end: string;
  room: string;
  /** Week number of the term. */
  week: number;
  status: ClassStatus;
};

/** 1 for the week that contains weekOne. Weeks of a term start on Monday. */
export function weekNumber(date: string, weekOne: string): number {
  return daysBetween(startOfWeek(weekOne), startOfWeek(date)) / 7 + 1;
}

/** The given weekday in the same Monday-to-Sunday week as `date`. */
export function dateInWeek(date: string, weekday: Weekday): string {
  return addDays(startOfWeek(date), WEEKDAYS.indexOf(weekday));
}

/** The first such weekday on or after `date`. */
export function nextWeekday(date: string, weekday: Weekday): string {
  return addDays(date, (WEEKDAYS.indexOf(weekday) - weekdayIndex(date) + 7) % 7);
}

/** Whether the timetable has the class on this date, before any exception. */
export function runsOn(series: ClassSchedule, date: string): boolean {
  if (WEEKDAYS[weekdayIndex(date)] !== series.weekday) return false;
  if (date < series.validFrom || (series.validUntil !== null && date > series.validUntil)) return false;
  if (series.excludedDates.includes(date)) return false;
  const week = weekNumber(date, series.weekOne);
  switch (series.weekRule) {
    case "all":
      return true;
    case "odd":
      return week % 2 !== 0;
    case "even":
      return week % 2 === 0;
    case "custom":
      return series.weeks.includes(week);
  }
}

/** The class planned for a date, with that week's exception applied. */
export function classOn<S extends ClassSchedule>(series: S, plannedDate: string, exception?: ClassException): Occurrence<S> {
  const moved = exception?.kind === "moved" ? exception : undefined;
  return {
    series,
    plannedDate,
    date: moved?.newDate ?? plannedDate,
    start: moved?.newStart ?? series.start,
    end: moved?.newEnd ?? series.end,
    room: moved?.newRoom ?? series.room,
    week: weekNumber(plannedDate, series.weekOne),
    status: exception?.kind ?? "on",
  };
}

/** Every class from `from` to `to`, both included, in order. Cancelled ones stay in, marked as such. */
export function expandClasses<S extends ClassSchedule>(series: S[], exceptions: ClassException[], from: string, to: string): Occurrence<S>[] {
  const found: Occurrence<S>[] = [];
  for (const item of series) {
    const own = new Map(exceptions.filter((e) => e.seriesId === item.id).map((e) => [e.date, e]));
    const dates = new Set<string>();
    for (let date = nextWeekday(from, item.weekday); date <= to; date = addDays(date, 7)) dates.add(date);
    // A class can move into these days from a week outside them.
    for (const { date, newDate } of own.values()) if (newDate !== null) dates.add(date);
    for (const date of dates) {
      if (!runsOn(item, date)) continue;
      const one = classOn(item, date, own.get(date));
      if (one.date >= from && one.date <= to) found.push(one);
    }
  }
  return found.sort(
    (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.series.id - b.series.id,
  );
}

/** Puts things that overlap side by side: each one's lane, and how many lanes its group needs. */
export function assignLanes<T extends { start: string; end: string }>(items: T[]): { item: T; lane: number; lanes: number }[] {
  const placed: { item: T; lane: number; lanes: number }[] = [];
  let group: typeof placed = [];
  let ends: string[] = [];
  const close = () => {
    for (const entry of group) entry.lanes = ends.length;
    placed.push(...group);
    group = [];
    ends = [];
  };
  for (const item of [...items].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))) {
    if (ends.every((end) => end <= item.start)) close();
    const free = ends.findIndex((end) => end <= item.start);
    const lane = free === -1 ? ends.length : free;
    ends[lane] = item.end;
    group.push({ item, lane, lanes: 1 });
  }
  close();
  return placed;
}

/** "1-6, 8, 10-13" as week numbers, or null if it doesn't read as such. */
export function parseWeeks(text: string): number[] | null {
  const weeks = new Set<number>();
  for (const part of text.replace(/\s*[-–]\s*/g, "-").split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(part);
    if (!match) return null;
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first < 1 || last > MAX_WEEK || last < first) return null;
    for (let week = first; week <= last; week++) weeks.add(week);
  }
  return weeks.size === 0 ? null : [...weeks].sort((a, b) => a - b);
}

/** Week numbers as people write them: "1-6, 8, 10-13". */
export function formatWeeks(weeks: number[]): string {
  const ranges: [number, number][] = [];
  for (const week of [...weeks].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && week <= last[1] + 1) last[1] = week;
    else ranges.push([week, week]);
  }
  return ranges.map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`)).join(", ");
}

/** "Every week", "Odd weeks", "Even weeks" or "Weeks 1-6, 8-13". */
export function weeksLabel({ weekRule, weeks }: Pick<ClassSchedule, "weekRule" | "weeks">): string {
  if (weekRule === "all") return "Every week";
  if (weekRule === "custom") return `${weeks.length === 1 ? "Week" : "Weeks"} ${formatWeeks(weeks)}`;
  return weekRule === "odd" ? "Odd weeks" : "Even weeks";
}

export const KIND_LABELS: Record<ClassKind, string> = { lecture: "Lecture", lab: "Lab", tutorial: "Tutorial", other: "Other" };
