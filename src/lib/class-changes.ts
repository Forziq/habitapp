import { TEXTS, asClass, pickTexts, sameTime, sameWeek, type AppClass, type AppWeeks, type At, type LinkClass, type Text, type Texts, type WeekVersion, type Weeks, appWeeks, linkWeeks } from "./class-link";
import { KIND_LABELS, WEEKDAYS, type ClassKind } from "./classes";
import { capitalise, dayMonth, shortDate } from "./dates";
import { addDays, daysBetween, startOfWeek, weekdayIndex } from "./day";

// What the timetable link changed and the user hasn't looked at. Nothing about it is stored but what
// the link said when they last did: comparing that with the link and the timetable gives the changes.

/** What the link said about a class when the user last looked. */
export type Seen = Texts & {
  weeks: Weeks;
  /** Where the link changed something the user had changed too: a text, or a week with its part. */
  asks: string[];
};

/** One thing that differs, e.g. Room: A-101. */
export type ChangeLine = { label: string; text: string };

type Part = "time" | "room";
export type Difference = {
  /** applied: the timetable follows the link already. waiting: the user has something else there. */
  status: "applied" | "waiting";
  /** What the timetable has, or had before it followed the link. null in a week: no class. */
  current: Record<string, WeekVersion | null>;
  next: Record<string, WeekVersion | null>;
} & (
  | { kind: "texts"; texts: Text[]; from: Texts; to: Texts }
  | { kind: "added" | "removed" | "on" | "off" }
  | { kind: "weeks"; parts: Part[]; /** All of the class from its first week on. */ onwards: boolean }
);

export const seenOf = (item: LinkClass): Seen => ({ ...pickTexts(item), weeks: linkWeeks(item), asks: [] });

const askAbout = (week: string, part: Part | "on") => `${week} ${part}`;

const isAhead = (one: WeekVersion | "off" | null | undefined, at: At) => one !== undefined && one !== null && one !== "off" && (one.date > at.date || (one.date === at.date && one.start > at.time));
const place = (week: string, one: WeekVersion) => `${daysBetween(week, one.date)} ${one.start} ${one.end}`;

/** The same day and times in another week. */
const shifted = (one: WeekVersion, from: string, to: string): WeekVersion => ({ ...one, date: addDays(one.date, daysBetween(from, to)) });

/**
 * The changes of one class. `parts` is how the app has it: more than one class after an edit "from now on".
 * Weeks that changed in the same way are one change.
 */
export function findDifferences(seen: Seen, link: LinkClass, parts: AppClass[], at: At): Difference[] {
  const now = linkWeeks(link);
  const app: AppWeeks = Object.assign({}, ...parts.map(appWeeks));
  const live = Object.values(app).some((one) => isAhead(one, at));
  const weeks = [...new Set([...Object.keys(seen.weeks), ...Object.keys(now)])].filter((week) => isAhead(seen.weeks[week], at) || isAhead(now[week], at)).sort();
  const had = weeks.filter((week) => seen.weeks[week]);
  const has = weeks.filter((week) => now[week]);
  // A class the user took off the timetable stays off.
  if (!live && has.length > 0) return [];

  const column = (list: string[], from: Record<string, WeekVersion | "off" | undefined>) =>
    Object.fromEntries(list.map((week) => [week, from[week] === undefined || from[week] === "off" ? null : from[week]])) as Record<string, WeekVersion | null>;
  if (had.length === 0) return has.length > 0 ? [{ kind: "added", status: "applied", current: column(has, {}), next: column(has, now) }] : [];
  if (has.length === 0) {
    const left = live ? Object.keys(app).filter((week) => isAhead(app[week], at)).sort() : had;
    return [{ kind: "removed", status: live ? "waiting" : "applied", current: column(left, live ? app : seen.weeks), next: column(left, {}) }];
  }

  const found: Difference[] = [];
  for (const status of ["applied", "waiting"] as const) {
    const texts = TEXTS.filter((text) => seen[text] !== link[text] && (status === "applied" ? parts.some((part) => part[text] === link[text]) : seen.asks.includes(text) && parts.some((part) => part[text] !== link[text])));
    const from = status === "applied" ? seen : (parts.find((part) => texts.some((text) => part[text] !== link[text])) ?? link);
    if (texts.length > 0) found.push({ kind: "texts", status, texts, from: pickTexts(from), to: pickTexts(link), current: column(has, app), next: column(has, now) });
  }

  const currentWeek = startOfWeek(at.date);
  const groups = new Map<string, { status: Difference["status"]; parts: Part[]; current: Weeks; next: Weeks }>();
  const loose = { on: { applied: [] as string[], waiting: [] as string[] }, off: { applied: [] as string[], waiting: [] as string[] } };
  for (const week of weeks) {
    const [l, p] = [now[week], app[week]];
    let s: WeekVersion | undefined = seen.weeks[week];
    if (!s && l && week === currentWeek) {
      // This week's class was over, and the new time puts it back. That's part of the new time, not an extra class.
      const like = weeks.find((other) => seen.weeks[other] && now[other] && place(other, now[other]) === place(week, l) && !sameWeek(seen.weeks[other], now[other]));
      if (like) s = shifted(seen.weeks[like], like, week);
    }
    if (!l) loose.off[p === undefined || p === "off" ? "applied" : "waiting"].push(week);
    else if (!s) {
      if (p !== undefined && p !== "off") loose.on.applied.push(week);
      else if (seen.asks.includes(askAbout(week, "on"))) loose.on.waiting.push(week);
    }
    else if (p !== undefined && p !== "off") {
      const changed: Record<Part, boolean> = { time: !sameTime(s, l), room: s.room !== l.room };
      const agrees: Record<Part, boolean> = { time: sameTime(p, l), room: p.room === l.room };
      for (const part of ["time", "room"] as const) {
        if (!changed[part] || (!agrees[part] && !seen.asks.includes(askAbout(week, part)))) continue;
        const status = agrees[part] ? "applied" : "waiting";
        const current = agrees[part] ? s : p;
        const key = [status, part, ...(part === "time" ? [place(week, current), place(week, l)] : [current.room, l.room])].join("\n");
        const group = groups.get(key) ?? { status, parts: [part], current: {}, next: {} };
        groups.set(key, group);
        group.current[week] = current;
        group.next[week] = l;
      }
    }
  }
  // A new time and a new room in the same weeks are one change.
  const joined = new Map<string, NonNullable<ReturnType<typeof groups.get>>>();
  for (const group of groups.values()) {
    const key = `${group.status} ${Object.keys(group.next).join()}`;
    const other = joined.get(key);
    if (other && !other.parts.includes(group.parts[0])) other.parts.push(...group.parts);
    else joined.set(other ? `${key} ${joined.size}` : key, group);
  }
  for (const { current, next, ...group } of joined.values()) {
    const first = Object.keys(next)[0];
    found.push({ kind: "weeks", ...group, current, next, onwards: has.every((week) => week < first || next[week]) && (Object.keys(next).length > 1 || has.length === 1) });
  }
  for (const kind of ["off", "on"] as const) {
    for (const status of ["applied", "waiting"] as const) {
      const list = loose[kind][status];
      if (list.length === 0) continue;
      const before = kind === "on" ? {} : status === "applied" ? seen.weeks : app;
      found.push({ kind, status, current: column(list, before), next: column(list, now) });
    }
  }
  return found;
}

const MAX_DATES = 3;
const TEXT_LABELS: Record<Text, string> = { title: "Title", moduleCode: "Module", kind: "Type", lecturer: "Lecturer" };

/** "18 Jan", "18 Jan, 25 Jan and 1 Feb", "18 Jan to 26 Apr (14 weeks)" or "18 Jan, 1 Feb and 4 more". */
export function formatDates(dates: string[]): string {
  if (dates.length > MAX_DATES) {
    const inARow = dates.every((date, i) => i === 0 || date === addDays(dates[i - 1], 7));
    if (inARow) return `${dayMonth(dates[0])} to ${dayMonth(dates.at(-1)!)} (${dates.length} weeks)`;
    return `${dates.slice(0, MAX_DATES - 1).map(dayMonth).join(", ")} and ${dates.length - MAX_DATES + 1} more`;
  }
  const texts = dates.map(dayMonth);
  return texts.length > 1 ? `${texts.slice(0, -1).join(", ")} and ${texts.at(-1)}` : texts.join("");
}

const onDays = (column: Record<string, WeekVersion | null>) => Object.values(column).flatMap((one) => (one ? [one.date] : []));
const weekdays = (date: string) => `${capitalise(WEEKDAYS[weekdayIndex(date)])}s`;

function textLine(text: Text, version: Texts): ChangeLine {
  const value = text === "kind" ? KIND_LABELS[version.kind as ClassKind] : version[text];
  return { label: TEXT_LABELS[text], text: value || "None" };
}

/** A whole class, for when the other side doesn't have it. */
function wholeClass(column: Record<string, WeekVersion | null>): ChangeLine[] {
  const weeks = Object.fromEntries(Object.entries(column).filter(([, one]) => one !== null)) as Weeks;
  const { weekday, start, end, room } = asClass({ title: "", moduleCode: "", kind: "other", lecturer: "" }, weeks);
  return [{ label: "Time", text: `${capitalise(weekday)}s ${start}–${end}` }, ...(room ? [{ label: "Room", text: room }] : []), { label: "Dates", text: formatDates(onDays(column)) }];
}

/** The change in words: both sides with only what differs, the first day it's about, and which days when that isn't said. */
export function describeDifference(found: Difference, today: string): { date: string; scope: string; current: ChangeLine[]; next: ChangeLine[] } {
  const date = [...onDays(found.current), ...onDays(found.next)].sort().find((day) => day >= today) ?? today;
  const { current, next } = found;
  switch (found.kind) {
    case "texts":
      return { date, scope: "", current: found.texts.map((text) => textLine(text, found.from)), next: found.texts.map((text) => textLine(text, found.to)) };
    case "added":
      return { date, scope: "", current: [{ label: "", text: "Not in your timetable" }], next: wholeClass(next) };
    case "removed":
      return { date, scope: "", current: wholeClass(current), next: [{ label: "", text: "Removed" }] };
    case "on":
      return { date, scope: "", current: [{ label: "No class on", text: formatDates(onDays(next)) }], next: [{ label: "Class on", text: formatDates(onDays(next)) }] };
    case "off":
      return { date, scope: "", current: [{ label: "Class on", text: formatDates(onDays(current)) }], next: [{ label: "No class on", text: formatDates(onDays(current)) }] };
    case "weeks": {
      const list = Object.keys(next);
      const single = list.length === 1 && !found.onwards;
      const side = (column: Record<string, WeekVersion | null>): ChangeLine[] => {
        const one = column[list[0]]!;
        return found.parts.map((part) =>
          part === "room" ? { label: "Room", text: one.room || "No room" } : { label: "Time", text: `${single ? `${shortDate(one.date)},` : weekdays(one.date)} ${one.start}–${one.end}` },
        );
      };
      const dates = formatDates(onDays(next));
      const scope = found.onwards ? `From ${shortDate(date)} on` : single ? `Only ${shortDate(date)}` : dates.includes(" to ") ? dates : `On ${dates}`;
      return { date, scope, current: side(current), next: side(next) };
    }
  }
}

/** What the user has seen once a change is answered. */
export function markSeen(seen: Seen, link: LinkClass, found: Difference): Seen {
  if (found.kind === "texts") return { ...seen, ...Object.fromEntries(found.texts.map((text) => [text, link[text]])) };
  const weeks = { ...seen.weeks };
  for (const [week, one] of Object.entries(found.next)) {
    if (one === null) delete weeks[week];
    else if (found.kind !== "weeks" || !weeks[week]) weeks[week] = one;
    else {
      const time = found.parts.includes("time") ? one : weeks[week];
      weeks[week] = { date: time.date, start: time.start, end: time.end, room: found.parts.includes("room") ? one.room : weeks[week].room };
    }
  }
  return found.kind === "added" ? { ...seen, ...pickTexts(link), weeks } : found.kind === "removed" ? { ...seen, weeks: {} } : { ...seen, weeks };
}

/**
 * Run before an update is followed. Notes where it clashes with the user's own changes, and lets go of
 * what needs no question: classes and weeks they took off, what they have just like that, and what's over.
 */
export function settle(seen: Seen, before: LinkClass, after: LinkClass, parts: AppClass[], at: At): Seen {
  const [was, is] = [linkWeeks(before), linkWeeks(after)];
  const app: AppWeeks = Object.assign({}, ...parts.map(appWeeks));
  if (before.weeks.length > 0 && Object.keys(app).length === 0) return seenOf(after);

  const result: Seen = { ...seen, weeks: Object.fromEntries(Object.entries(seen.weeks).filter(([, one]) => isAhead(one, at))), asks: [] };
  for (const text of TEXTS) {
    // From before the app kept this one: filling it in is no change to review.
    if (seen[text] === undefined) result[text] = after[text] as never;
    if (parts.every((part) => part[text] === before[text])) continue;
    if (before[text] !== after[text] && parts.every((part) => part[text] === after[text])) result[text] = after[text] as never;
    else if (before[text] !== after[text] || seen.asks.includes(text)) result.asks.push(text);
  }
  for (const week of new Set([...before.weeks, ...after.weeks])) {
    const [b, a] = [was[week], is[week]];
    const own = app[week];
    if (own === undefined || own === "off") {
      if (b && a) result.weeks[week] = a;
      else if (b) delete result.weeks[week];
      else result.asks.push(askAbout(week, "on"));
      continue;
    }
    if (!a || (b && sameWeek(own, b))) continue;
    // The user's own week: one the link never had counts as known the way it is.
    if (!b) result.weeks[week] = own;
    if (sameWeek(own, a)) result.weeks[week] = a;
    const differs = { time: !sameTime(own, a) && (!b || !sameTime(own, b)), room: own.room !== a.room && (!b || own.room !== b.room) };
    const changed = { time: !b || !sameTime(a, b), room: !b || a.room !== b.room };
    for (const part of ["time", "room"] as const) if (differs[part] && (changed[part] || seen.asks.includes(askAbout(week, part)))) result.asks.push(askAbout(week, part));
  }
  return result;
}
