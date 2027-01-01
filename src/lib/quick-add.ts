// Reads a task typed in one line, e.g. "Hand in essay fri 3pm #college !high remind 1h".
// Runs in the browser for the live preview and on the server to add the task.
import { GB, type ParsedResult } from "chrono-node/en";
import { addDays, dublinParts, startOfWeek, weekdayIndex } from "./day";
import { ALL_WEEKDAYS } from "./habits";
import { firstOccurrence, nextDate, type Recurrence } from "./recurrence";
import { REMINDER_MAX } from "./task-reminders";

export type QuickAdd = {
  /** What is left once everything understood is taken out. Empty if that was all there was. */
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: number;
  /** null when no list was named. */
  listId: number | null;
  reminderOffsetMin: number | null;
  recurrence: Recurrence | null;
  /** The words that gave the date, time and rule, as typed. */
  understood: string;
};

export type QuickAddContext = {
  now: Date;
  /** The app's day, which can still be yesterday after midnight. */
  today: string;
  lists: { id: number; name: string }[];
  /** Used when the text has no date. */
  defaultDate?: string | null;
};

/** Stands in for words already understood. Same length, so positions in the text stay right. */
const TAKEN = "\uE000";

const PRIORITIES: Record<string, number> = { high: 3, medium: 2, med: 2, low: 1 };
const DAY_PARTS: [RegExp, string][] = [
  [/\bmorning\b/i, "09:00"],
  [/\bafternoon\b/i, "14:00"],
  [/\bevening\b/i, "18:00"],
  [/\b(?:to)?night\b/i, "20:00"],
];

const DAY = "(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?";
const DAY_STARTS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = `\\d{1,3}|${Object.keys(NUMBERS).join("|")}`;
const NTH = "(\\d{1,2})(?:st|nd|rd|th)";
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";

/** "weekly" and "monthly" depend on the date, which is only known once the whole text is read. */
type Rule = Recurrence | "weekly" | "monthly";
type RulePattern = [RegExp, (match: RegExpExecArray) => { rule: Rule; time?: string } | null];

const count = (text: string) => NUMBERS[text.toLowerCase()] ?? Number(text);
const interval = (days: number) => (days >= 1 && days <= 365 ? { rule: { type: "interval" as const, days } } : null);
const monthlyOn = (day: number) => (day >= 1 && day <= 31 ? { rule: { type: "monthly" as const, day } } : null);
const rule = (value: Rule) => () => ({ rule: value });

const RULES: RulePattern[] = [
  [/\bevery ?day\b|\beach day\b/i, rule({ type: "daily" })],
  [/\bevery (?:morning|afternoon|evening|night)\b/i, (m) => ({ rule: { type: "daily" }, time: dayPart(m[0]) })],
  [/\bevery weekday\b/i, rule({ type: "weekdays", weekdays: 0b0011111 })],
  [/\bevery weekend\b/i, rule({ type: "weekdays", weekdays: 0b1100000 })],
  [/\bevery other day\b/i, () => interval(2)],
  [/\b(?:every other week|every fortnight)\b/i, () => interval(14)],
  [new RegExp(`\\bevery (${COUNT}) (day|week)s?\\b`, "i"), (m) => interval(count(m[1]) * (m[2].toLowerCase() === "week" ? 7 : 1))],
  [new RegExp(`\\b(?:monthly|every month) on (?:the )?${NTH}\\b`, "i"), (m) => monthlyOn(Number(m[1]))],
  [new RegExp(`\\bevery ${NTH}(?: of the month)?(?=\\s|$|${TAKEN})`, "i"), (m) => monthlyOn(Number(m[1]))],
  [/\bevery week\b/i, rule("weekly")],
  [/\bevery month\b/i, rule("monthly")],
  [
    new RegExp(`\\bevery ${DAY}(?:(?:\\s*[,&+]\\s*|\\s+and\\s+|\\s*,\\s*and\\s+|\\s+)${DAY})*\\b`, "i"),
    (m) => {
      const mask = [...m[0].slice("every".length).toLowerCase().matchAll(/[a-z]+/g)].reduce((bits, [word]) => {
        const day = DAY_STARTS.indexOf(word.slice(0, 3));
        return day < 0 ? bits : bits | (1 << day);
      }, 0);
      return { rule: mask === ALL_WEEKDAYS ? { type: "daily" } : { type: "weekdays", weekdays: mask } };
    },
  ],
];
/** On their own these are also adjectives ("the weekly report"), so they only count at the end or next to a date. */
const ADVERBS: RulePattern[] = [
  [/\bdaily\b/i, rule({ type: "daily" })],
  [/\bweekly\b/i, rule("weekly")],
  [/\bfortnightly\b/i, () => interval(14)],
  [/\bmonthly\b/i, rule("monthly")],
];

function dayPart(text: string): string | undefined {
  return DAY_PARTS.find(([word]) => word.test(text))?.[1];
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = ({ date, hour, minute }: { date: string; hour: number; minute: number }) => `${date}T${pad(hour)}:${pad(minute)}`;

/** Dublin's wall clock handed to chrono as if it were UTC, so the device's own time zone never matters. */
const reference = (wallClock: string) => ({ instant: new Date(`${wallClock}:00Z`), timezone: 0 });

function dateOf({ start }: ParsedResult): string {
  return `${start.get("year")}-${pad(start.get("month")!)}-${pad(start.get("day")!)}`;
}

/** The time in a match: one that was typed, or a usual one for "morning" and the like. */
function timeOf({ start, text }: ParsedResult): string | null {
  if (!start.isCertain("hour")) return dayPart(text) ?? null;
  let hour = start.get("hour")!;
  // "at 5" is the afternoon. "05:00" and "5am" say otherwise.
  if (!start.isCertain("meridiem") && hour >= 1 && hour <= 6 && !/\b0\d:\d\d/.test(text)) hour += 12;
  return `${pad(hour)}:${pad(start.get("minute") ?? 0)}`;
}

function namesDay({ start, text }: ParsedResult): boolean {
  return start.isCertain("day") || start.isCertain("weekday") || /^(?:this |next month$)/i.test(text);
}

const DURATION = /\d\s*(?:h|hrs?|hours?|m|mins?|minutes?|days?|weeks?|months?|years?)\b/i;
const nothingAfter = (text: string) => new RegExp(`^\\s*(?:$|${TAKEN}|(?:on|at|from|starting)\\s+${TAKEN})`).test(text);

/** Chrono also finds dates in ordinary words: "28 days later", "the March budget", "sun cream", "today's notes". */
function isMeant(result: ParsedResult, text: string): boolean {
  const { start } = result;
  const before = text.slice(0, result.index);
  const after = text.slice(result.index + result.text.length);
  if (/^['’]/.test(after)) return false;
  if (/^(?:last\b|yesterday|morning$|afternoon$|evening$|night$)/i.test(result.text) || /\bago$/i.test(result.text)) return false;
  if (DURATION.test(result.text) && !/^in\b|\bfrom now$/i.test(result.text)) return false;
  if (/^(?:sun|sat)$/i.test(result.text) && !nothingAfter(after) && !/\b(?:on|by|due|for|until)\s*$/i.test(before)) return false;
  return namesDay(result) || start.isCertain("hour") || dayPart(result.text) !== undefined;
}

export function parseQuickAdd(text: string, { now, today, lists, defaultDate = null }: QuickAddContext): QuickAdd {
  let rest = text;
  /** Where the words about when were, in the order they were found. */
  const when: { start: number; end: number }[] = [];

  /** Takes words out of the title, with the "on" or "by" that led up to them. */
  function take(start: number, length: number, options: { when?: boolean } = {}) {
    const end = start + length;
    const lead = options.when ? (/(?:\b(?:on|at|by|due|from|starting|for)\s+)+(?:the\s+)?$/i.exec(rest.slice(0, start))?.[0].length ?? 0) : 0;
    rest = rest.slice(0, start - lead) + TAKEN.repeat(lead + length) + rest.slice(end);
    if (options.when) when.push({ start: start - lead, end });
  }

  let priority = 0;
  for (const match of text.matchAll(/(?<=^|\s)!(high|medium|med|low)\b/gi)) {
    priority = PRIORITIES[match[1].toLowerCase()];
    take(match.index, match[0].length);
  }

  const list = findList(rest, lists);
  if (list) take(list.start, list.length);

  let repeat: Rule | null = null;
  let time: string | null = null;
  const findRule = (patterns: RulePattern[], allowed: (after: string) => boolean = () => true) => {
    for (const [pattern, read] of patterns) {
      const match = repeat === null ? pattern.exec(rest) : null;
      const found = match && allowed(rest.slice(match.index + match[0].length)) ? read(match) : null;
      if (!match || !found) continue;
      repeat = found.rule;
      time = found.time ?? null;
      take(match.index, match[0].length, { when: true });
    }
  };
  findRule(RULES);
  const usualTime: string | null = time;

  const remind = /\bremind(?: me)?\s+(\d{1,4})\s?(m|mins?|minutes?|h|hrs?|hours?|d|days?)(?:\s+before)?\b/i.exec(rest);
  const offset = remind ? Number(remind[1]) * { m: 1, h: 60, d: 1440 }[remind[2][0].toLowerCase() as "m" | "h" | "d"] : null;
  const reminder = remind && offset! <= REMINDER_MAX ? remind : null;
  // Out of the way for now. It goes back if there turns out to be no date to count from.
  if (remind) rest = rest.slice(0, remind.index) + TAKEN.repeat(remind[0].length) + rest.slice(remind.index + remind[0].length);

  let date: string | null = null;
  const ownDates: [RegExp, (match: RegExpExecArray) => string | null][] = [
    [/\bnext week\b/i, () => addDays(startOfWeek(today), 7)],
    [/\bin a fortnight\b/i, () => addDays(today, 14)],
    [
      new RegExp(`(?:(?<=\\b(?:on|by|due|for)\\s+)the ${NTH}\\b(?!\\s+(?:of\\s+)?${MONTH})|\\bthe ${NTH}(?=\\s*(?:$|${TAKEN})))`, "i"),
      (m) => {
        const day = Number(m[1] ?? m[2]);
        return day >= 1 && day <= 31 ? firstOccurrence({ type: "monthly", day }, today) : null;
      },
    ],
  ];
  for (const [pattern, read] of ownDates) {
    if (date !== null) break;
    const match: RegExpExecArray | null = pattern.exec(rest);
    const found: string | null = match && read(match);
    if (!match || !found) continue;
    date = found;
    take(match.index, match[0].length, { when: true });
  }

  const wall = dublinParts(now);
  const wallClock = clock(wall);
  // After midnight the app's day is nearly over, so "tonight" and weekdays count from its end.
  const appClock = wall.date === today ? wallClock : `${today}T23:59`;
  time = null;
  // Chrono reads the "from 4" in "from 4 Jan" as a time, so it doesn't get to see that "from".
  const readable = rest.replace(new RegExp(`\\bfrom(?=\\s+\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH})`, "gi"), (word) => "-".repeat(word.length));
  for (const result of GB.parse(readable, reference(appClock), { forwardDate: true })) {
    if (!isMeant(result, rest)) continue;
    const hasDay = namesDay(result);
    const resultTime = timeOf(result);
    if ((hasDay && date !== null) || (resultTime !== null && time !== null)) continue;
    if (result.start.isCertain("second")) {
      // "in 2 hours" counts from the clock, not from the app's day.
      const [exact] = GB.parse(result.text, reference(wallClock));
      date = dateOf(exact);
      time = `${pad(exact.start.get("hour")!)}:${pad(exact.start.get("minute")!)}`;
    } else {
      if (hasDay) {
        date = dateOf(result);
        // Said on a Sunday, "Sunday" is next week's: today has a shorter name.
        const bareWeekday = result.start.isCertain("weekday") && !result.start.isCertain("day") && resultTime === null;
        if (bareWeekday && date === today && !/^this\b/i.test(result.text)) date = addDays(date, 7);
      }
      if (resultTime !== null) time = resultTime;
    }
    take(result.index, result.text.length, { when: true });
  }
  findRule(ADVERBS, nothingAfter);
  time ??= usualTime;

  const passed = (day: string) => time !== null && `${day}T${time}` <= wallClock;
  const recurrence = settleRule(repeat, date ?? defaultDate ?? today);
  if (recurrence) {
    const from = firstOccurrence(recurrence, date ?? defaultDate ?? today);
    date = date === null && passed(from) ? nextDate(recurrence, from) : recurrence.type === "daily" || recurrence.type === "interval" ? (date ?? from) : from;
  } else if (date === null) {
    if (time === null || (defaultDate !== null && defaultDate !== today)) date = defaultDate;
    else date = passed(wall.date) ? addDays(wall.date, 1) : wall.date;
  }

  if (remind && !(reminder && date)) rest = rest.slice(0, remind.index) + remind[0] + rest.slice(remind.index + remind[0].length);

  const tidy = (value: string) => value.replaceAll(TAKEN, " ").replace(/\s+/g, " ").trim();
  return {
    title: tidy(rest),
    dueDate: date,
    dueTime: date ? time : null,
    priority,
    listId: list?.id ?? null,
    reminderOffsetMin: reminder && date ? offset : null,
    recurrence,
    understood: tidy(when.sort((a, b) => a.start - b.start).map(({ start, end }) => text.slice(start, end)).join(" ")),
  };
}

function settleRule(repeat: Rule | null, date: string): Recurrence | null {
  if (repeat === "weekly") return { type: "weekdays", weekdays: 1 << weekdayIndex(date) };
  if (repeat === "monthly") return { type: "monthly", day: Number(date.slice(8)) };
  return repeat;
}

/** "#home jobs", "#homejobs" or "#home-jobs". The longest name wins, so "Home jobs" beats "Home". */
function findList(text: string, lists: QuickAddContext["lists"]): { id: number; start: number; length: number } | null {
  const lower = text.toLowerCase();
  const names = lists
    .flatMap(({ id, name }) => [" ", "", "-"].map((space) => ({ id, tag: `#${name.trim().toLowerCase().replace(/\s+/g, space)}` })))
    .sort((a, b) => b.tag.length - a.tag.length);
  for (const match of lower.matchAll(/(?<=^|\s)#/g)) {
    const found = names.find(({ tag }) => lower.startsWith(tag, match.index) && !/^[\p{L}\p{N}_-]/u.test(lower.slice(match.index + tag.length)));
    if (found) return { id: found.id, start: match.index, length: found.tag.length };
  }
  return null;
}
