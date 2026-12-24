import { CLASS_KINDS, MAX_WEEK, WEEKDAYS, dateInWeek, parseWeeks, weekNumber, type ClassKind, type ClassSchedule, type Weekday } from "./classes";
import { addDays, startOfWeek, weekdayIndex } from "./day";

// The timetable behind a calendar link: turns its dated events into weekly classes, finds out
// what an update changed, and what of that the user had changed as well. A week is named by its
// Monday throughout.

/** An event of the link, in Dublin time. */
export type LinkEvent = { uid: string; moduleCode: string; title: string; kind: ClassKind; lecturer: string; date: string; start: string; end: string; room: string };

/** How one week differs. null means as usual. */
export type OneOff = { newDate: string | null; newStart: string | null; newEnd: string | null; newRoom: string | null };

/** What a class is, with the weeks it's on. */
export type ClassVersion = { moduleCode: string; title: string; kind: ClassKind; lecturer: string; weekday: Weekday; start: string; end: string; room: string; weeks: string[] };

/** A class as the link has it. */
export type LinkClass = ClassVersion & { oneOffs: Record<string, OneOff>; uids: string[] };

/** A class as the app has it. "off" is a week the user cancelled. */
export type AppClass = ClassVersion & { oneOffs: Record<string, OneOff | "off"> };

/** A class in one week. */
export type WeekVersion = { date: string; start: string; end: string; room: string };

/** A moment in Dublin. */
export type At = { date: string; time: string };

/** With fewer weeks than this a class is taken for the exception to another one. */
const MIN_WEEKS = 3;
const MAX_LENGTH = { title: 100, moduleCode: 20, lecturer: 80, room: 60 };

/** With fewer weeks than this between them, two terms are one class. The summer is longer. */
const MAX_GAP_WEEKS = 10;

const CODE = /\b[A-Z]{2,5}[ -]?\d{3,5}[A-Z]?\b/;
/** The college's own number after a module code, as in "COMP 2007(10001C)". */
const CODE_ID = /^\s*\((?=[^)]*\d)[A-Z0-9-]{3,12}\)/i;
const SEMESTER = /^sem(?:ester)?\.?\s*\d(?:\s*[&+-]\s*(?:sem(?:ester)?\.?\s*)?\d)?$/i;
/** The kind of room and its seats, as in "A-101 (C30)". */
const ROOM_SIZE = /\s*\([A-Z]\d{1,3}\)$/;
const KIND_WORDS: Partial<Record<ClassKind, string>> = {
  lecture: "lectures?|lect?",
  lab: "labs?|laborator(?:y|ies)|practicals?|prac?",
  tutorial: "tutorials?|tut|seminars?",
};
const SEPARATOR = /(\s[-–—]\s|[|:;,()[\]/])/;

function kindOf(text: string, pattern: (words: string) => RegExp): ClassKind | undefined {
  return CLASS_KINDS.find((kind) => KIND_WORDS[kind] !== undefined && pattern(KIND_WORDS[kind]).test(text));
}

/** "Lab", also with its group: "Lab 2", "Lab Group B". */
const whole = (words: string) => new RegExp(`^(?:${words})\\.?(?:\\s*(?:group|grp)?\\s*[A-Z0-9]{1,2})?$`, "i");
const last = (words: string) => new RegExp(`\\S\\s+(?:${words})$`, "i");

/** "Byrne, Aoife; Walsh, Tom" as "Aoife Byrne, Tom Walsh". A list in any other form stays as it is. */
function lecturerOf(description: string): string {
  const names = /^\s*(?:staff|lecturers?|teachers?|tutors?)(?: names?)?\s*:[^\S\n]*([^\n]+)/im.exec(description)?.[1].trim() ?? "";
  return names
    .split(/\s*;\s*/)
    .map((name) => name.replace(/^([^,]+),\s*([^,]+)$/, "$2 $1").trim())
    .filter(Boolean)
    .join(", ")
    .slice(0, MAX_LENGTH.lecturer)
    .trim();
}

/**
 * Reads the module, title, type and lecturer from an event's text. Colleges write these in many ways, such as
 * "COMP 2007(10001C)/Databases/Lec/Sem1", "COMP2007 Databases - Lecture" or "Databases (Lab)". The type is only taken from where it stands on
 * its own, so that "Laboratory Safety" stays a title.
 */
export function describeEvent(event: { title: string; description: string; categories: string[]; location: string }): Pick<LinkEvent, "moduleCode" | "title" | "kind" | "lecturer" | "room"> {
  const labelled = /\b(?:module|course|code)\b[^:\n]*:[^\S\n]*([^\n]+)/i.exec(event.description)?.[1] ?? "";
  const code = (CODE.exec(event.title) ?? CODE.exec(labelled))?.[0] ?? "";
  const place = code === "" ? -1 : event.title.indexOf(code);
  const rest = place === -1 ? event.title : `${event.title.slice(0, place)} ${event.title.slice(place + code.length).replace(CODE_ID, " ")}`;
  const parts = rest.split(SEPARATOR);

  let kind: ClassKind | undefined;
  const kept = parts.map((part) => {
    if (SEMESTER.test(part.trim())) return "";
    const found = kindOf(part.trim(), whole);
    if (found === undefined) return part;
    kind ??= found;
    return "";
  });
  let title = kept.join("").replace(/\(\s*\)|\[\s*\]/g, " ");
  const edge = /^[\s\-–—|:;,/]+|[\s\-–—|:;,/]+$/g;
  title = title.replace(/([|:;,/]|\s[-–—])(?:\s*[-–—|:;,/])+/g, "$1").replace(edge, "").replace(/\s+/g, " ");
  if (kind === undefined) {
    kind = kindOf(title, last);
    if (kind !== undefined) title = title.replace(/\s+\S+$/, "").replace(edge, "");
  }
  const type = /\btype\b[^:\n]*:[^\S\n]*([^\n]+)/i.exec(event.description)?.[1] ?? "";
  for (const text of [...event.categories, type]) kind ??= kindOf(text.trim(), whole);

  return {
    moduleCode: code.slice(0, MAX_LENGTH.moduleCode),
    title: (title || code || "Class").slice(0, MAX_LENGTH.title).trim(),
    kind: kind ?? "other",
    lecturer: lecturerOf(event.description),
    room: event.location.replace(ROOM_SIZE, "").slice(0, MAX_LENGTH.room).trim(),
  };
}

const identity = ({ moduleCode, title, kind }: ClassVersion) => `${moduleCode}\n${title}\n${kind}`.toLowerCase();
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** How far apart two classes are in the week. */
const distance = (a: ClassVersion, b: ClassVersion) =>
  Math.abs(WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday)) * 1440 + Math.abs(minutes(a.start) - minutes(b.start)) + (a.room === b.room ? 0 : 1);

const orNull = <T>(value: T, usual: T): T | null => (value === usual ? null : value);

/** What makes one week differ from the class, or null if nothing does. */
export function oneOffOf(usual: Pick<ClassVersion, "weekday" | "start" | "end" | "room">, week: string, one: WeekVersion): OneOff | null {
  const result = {
    newDate: orNull(one.date, dateInWeek(week, usual.weekday)),
    newStart: orNull(one.start, usual.start),
    newEnd: orNull(one.end, usual.end),
    newRoom: orNull(one.room, usual.room),
  };
  return Object.values(result).some((value) => value !== null) ? result : null;
}

/** The class in one week. A week the user cancelled gives the class as it would have been. */
export function inWeek({ weekday, start, end, room, oneOffs }: AppClass | LinkClass, week: string): WeekVersion {
  const own: OneOff | "off" | undefined = oneOffs[week];
  const changed = own === "off" ? undefined : own;
  return { date: changed?.newDate ?? dateInWeek(week, weekday), start: changed?.newStart ?? start, end: changed?.newEnd ?? end, room: changed?.newRoom ?? room };
}

function mostCommon(values: string[]): string {
  const count = (value: string) => values.filter((other) => other === value).length;
  return [...new Set(values)].reduce((best, value) => (count(value) > count(best) ? value : best));
}

/** The same place in the week in another year is another class. */
function byTerm(item: LinkClass): LinkClass[] {
  const terms: string[][] = [];
  for (const week of [...item.weeks].sort()) {
    const last = terms.at(-1)?.at(-1);
    if (last !== undefined && week <= addDays(last, 7 * MAX_GAP_WEEKS)) terms.at(-1)!.push(week);
    else terms.push([week]);
  }
  return terms.map((weeks) => ({ ...item, weeks, oneOffs: {}, uids: [...item.uids] }));
}

/** Puts events that repeat in the same place of the week together. A stray week or two become changes to the class they stand in for. */
export function groupEvents(events: LinkEvent[]): LinkClass[] {
  const groups = new Map<string, LinkClass>();
  const lecturers = new Map<LinkClass, string[]>();
  for (const { uid, date, ...rest } of events) {
    const weekday = WEEKDAYS[weekdayIndex(date)];
    const one: LinkClass = { ...rest, weekday, weeks: [], oneOffs: {}, uids: [] };
    const key = `${identity(one)}\n${weekday}\n${rest.start}\n${rest.end}\n${rest.room.toLowerCase()}`;
    const group = groups.get(key) ?? one;
    groups.set(key, group);
    lecturers.set(group, [...(lecturers.get(group) ?? []), rest.lecturer]);
    const week = startOfWeek(date);
    if (!group.weeks.includes(week)) group.weeks.push(week);
    if (!group.uids.includes(uid)) group.uids.push(uid);
  }
  // Someone who stands in for a week doesn't make it another class.
  for (const [group, names] of lecturers) group.lecturer = mostCommon(names);
  const all = [...groups.values()].flatMap(byTerm);

  const strays = new Set(all.filter((group) => group.weeks.length < MIN_WEEKS));
  const regular = all.filter((group) => !strays.has(group));
  for (const stray of strays) {
    const host = regular
      .filter(
        (group) =>
          identity(group) === identity(stray) &&
          stray.weeks.every((week) => !group.weeks.includes(week) && week >= addDays(group.weeks[0], -7) && week <= addDays(group.weeks.at(-1)!, 7)),
      )
      .sort((a, b) => distance(a, stray) - distance(b, stray))[0];
    if (!host) {
      regular.push(stray);
      continue;
    }
    for (const week of stray.weeks) {
      host.weeks = [...host.weeks, week].sort();
      const own = oneOffOf(host, week, inWeek(stray, week));
      if (own) host.oneOffs[week] = own;
    }
    host.uids.push(...stray.uids);
  }
  return regular.sort((a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) || a.start.localeCompare(b.start) || identity(a).localeCompare(identity(b)));
}

/** The same class with only these weeks. */
export function withWeeks<C extends AppClass | LinkClass>(item: C, weeks: string[]): C {
  return { ...item, weeks, oneOffs: Object.fromEntries(Object.entries(item.oneOffs).filter(([week]) => weeks.includes(week))) };
}

/** Only the weeks in which the class hasn't started yet. Links often drop what's over, so the past is never compared. */
export function upcoming<C extends AppClass | LinkClass>(item: C, at: At): C {
  return withWeeks(
    item,
    item.weeks.filter((week) => {
      const { date, start } = inWeek(item, week);
      return date > at.date || (date === at.date && start > at.time);
    }),
  );
}

/** A class before and after an update. `old` is its place in the list given; a split takes some of that one's weeks. */
export type Match = { old: number | null; split: boolean; before: LinkClass | null; after: LinkClass | null };

/**
 * Pairs the classes of a link with those it had before. Some weeks of a class can have changed
 * and others not: then it's split, so each part is compared with what it was.
 */
export function matchClasses(old: LinkClass[], now: LinkClass[]): Match[] {
  const matches: Match[] = [];
  const left = new Set(old.keys());
  const fresh = new Set(now.keys());

  function pairUp(fits: (a: LinkClass, b: LinkClass) => boolean, cost: (a: LinkClass, b: LinkClass) => number) {
    const pairs = [...left].flatMap((a) => [...fresh].filter((b) => fits(old[a], now[b])).map((b) => ({ a, b, cost: cost(old[a], now[b]) })));
    for (const { a, b } of pairs.sort((x, y) => x.cost - y.cost)) {
      if (!left.has(a) || !fresh.has(b)) continue;
      left.delete(a);
      fresh.delete(b);
      matches.push({ old: a, split: false, before: old[a], after: now[b] });
    }
  }
  const missing = (a: LinkClass, b: LinkClass) => a.weeks.filter((week) => !b.weeks.includes(week)).length;
  const sameSlot = (a: LinkClass, b: LinkClass) => a.weekday === b.weekday && a.start === b.start && a.end === b.end;

  pairUp((a, b) => identity(a) === identity(b) && sameSlot(a, b) && a.room === b.room, missing);

  // Some weeks of a class became another one.
  for (const index of [...fresh]) {
    const part = now[index];
    const host = matches.find(({ before, after }) => before && after && identity(before) === identity(part) && part.weeks.every((week) => before.weeks.includes(week) && !after.weeks.includes(week)));
    if (!host?.before || !host.after) continue;
    fresh.delete(index);
    // A week or two stay changes to the class, as in groupEvents. So does what was like that before.
    if (part.weeks.length < MIN_WEEKS || part.weeks.every((week) => sameWeek(inWeek(host.before!, week), inWeek(part, week)))) {
      host.after = join(host.after, part);
      continue;
    }
    matches.push({ old: host.old, split: true, before: withWeeks(host.before, part.weeks), after: part });
    host.before = withWeeks(host.before, host.before.weeks.filter((week) => !part.weeks.includes(week)));
  }
  pairUp((a, b) => identity(a) === identity(b) && sameSlot(a, b), missing);
  // Some links number their events afresh each time, so an id alone proves nothing.
  pairUp(
    (a, b) => a.uids.some((uid) => b.uids.includes(uid)) && (a.title === b.title || (a.moduleCode !== "" && a.moduleCode === b.moduleCode) || sameSlot(a, b)),
    distance,
  );
  pairUp((a, b) => identity(a) === identity(b) && a.weeks.length > 0, distance);

  for (const index of left) if (old[index].weeks.length > 0) matches.push({ old: index, split: false, before: old[index], after: null });
  for (const index of fresh) matches.push({ old: null, split: false, before: null, after: now[index] });
  keepWeeks(matches);
  return matches.map((match) => (match.before && match.after ? { ...match, after: keepShape(match.before, match.after) } : match));
}

/**
 * A class can be on at several times, each a class of its own here. A week that moves from one to the
 * other stays with the one that had it, and so does what the user changed about it.
 */
function keepWeeks(matches: Match[]): void {
  for (const from of [...matches]) {
    for (const to of [...matches]) {
      if (from === to || !from.before || !to.after || identity(from.before) !== identity(to.after)) continue;
      const moved = from.before.weeks.filter((week) => !from.after?.weeks.includes(week) && to.after!.weeks.includes(week) && !to.before?.weeks.includes(week));
      if (moved.length === 0) continue;
      const part = withWeeks(to.after, moved);
      to.after = withWeeks(to.after, to.after.weeks.filter((week) => !moved.includes(week)));
      if (!from.after) {
        from.after = part;
      } else if (to.before === null && !from.split && moved.length >= MIN_WEEKS) {
        matches.push({ old: from.old, split: true, before: withWeeks(from.before, moved), after: part });
        from.before = withWeeks(from.before, from.before.weeks.filter((week) => !moved.includes(week)));
      } else {
        from.after = join(from.after, part);
      }
    }
  }
  for (const empty of matches.filter(({ before, after }) => !before && after?.weeks.length === 0)) matches.splice(matches.indexOf(empty), 1);
}

/** Adds the weeks of one class to another, as changes where they differ. */
function join(host: LinkClass, part: LinkClass): LinkClass {
  const oneOffs = { ...host.oneOffs };
  for (const week of part.weeks) {
    const own = oneOffOf(host, week, inWeek(part, week));
    if (own) oneOffs[week] = own;
  }
  return { ...host, weeks: [...host.weeks, ...part.weeks].sort(), oneOffs, uids: [...new Set([...host.uids, ...part.uids])] };
}

/**
 * Near the end of term a link may only have the last weeks, so what was one week's change can look
 * like the usual. If the weeks both have are as they were, the class stays written down as it was.
 */
function keepShape(before: LinkClass, after: LinkClass): LinkClass {
  const shared = after.weeks.filter((week) => before.weeks.includes(week));
  if (shared.length === 0 || !shared.every((week) => sameWeek(inWeek(before, week), inWeek(after, week)))) return after;
  const { weekday, start, end, room } = before;
  return join({ ...after, weekday, start, end, room, weeks: [], oneOffs: {} }, after);
}

export const sameTime = (a: Pick<WeekVersion, "date" | "start" | "end">, b: Pick<WeekVersion, "date" | "start" | "end">) => a.date === b.date && a.start === b.start && a.end === b.end;
export const sameWeek = (a: WeekVersion, b: WeekVersion) => sameTime(a, b) && a.room === b.room;

/** The parts of a class that aren't about a week. */
export const TEXTS = ["title", "moduleCode", "kind", "lecturer"] as const;
export type Text = (typeof TEXTS)[number];
export type Texts = Pick<ClassVersion, Text>;

/** How a class is in each of its weeks. "off" is one the user cancelled. */
export type Weeks = Record<string, WeekVersion>;
export type AppWeeks = Record<string, WeekVersion | "off">;

export const linkWeeks = (item: LinkClass): Weeks => Object.fromEntries(item.weeks.map((week) => [week, inWeek(item, week)]));
export const appWeeks = (item: AppClass): AppWeeks => Object.fromEntries(item.weeks.map((week) => [week, item.oneOffs[week] === "off" ? "off" : inWeek(item, week)]));

/** Whether the user changed a class of the link, or one of its weeks. Weeks taken off don't count. */
export function isEdited(before: LinkClass, app: AppClass): boolean {
  const [link, own] = [linkWeeks(before), appWeeks(app)];
  return (
    app.weeks.length > 0 &&
    (TEXTS.some((text) => app[text] !== before[text]) || app.weeks.some((week) => link[week] && (own[week] === "off" || !sameWeek(link[week], own[week]))))
  );
}

/**
 * What an update makes of a class in the app. What the user hasn't changed follows the link, and what
 * they have stays: the day with its times, the room and each text on their own. All versions only have
 * weeks still to come; the current one may be half over. `gone` and `edited` speak for the whole class
 * where the app has it in parts, and `owns` for the weeks this part would take.
 */
export function followLink(
  before: LinkClass,
  after: LinkClass,
  app: AppClass,
  { currentWeek, owns = () => true, gone = after.weeks.length === 0, edited = isEdited(before, app) }: { currentWeek: string; owns?: (week: string) => boolean; gone?: boolean; edited?: boolean },
): { texts: Partial<Texts>; weeks: AppWeeks } {
  const [was, is, own] = [linkWeeks(before), linkWeeks(after), appWeeks(app)];
  const texts: Partial<Texts> = gone ? {} : Object.fromEntries(TEXTS.filter((text) => app[text] === before[text] && app[text] !== after[text]).map((text) => [text, after[text]]));
  const weeks: AppWeeks = {};

  for (const week of app.weeks) {
    const [b, a, p] = [was[week], is[week], own[week]];
    if (b && !a) {
      // A class the user changed isn't dropped without asking, nor a week they moved.
      const movedByUser = typeof app.oneOffs[week] === "object" && p !== "off" && !sameWeek(p, b);
      if (gone ? edited : movedByUser) weeks[week] = p;
    } else if (b && a && p !== "off") {
      const time = sameTime(p, b) ? a : p;
      weeks[week] = { date: time.date, start: time.start, end: time.end, room: p.room === b.room ? a.room : p.room };
    } else {
      weeks[week] = p;
    }
  }

  // Someone who took weeks off a class may not want the new ones either.
  const tookOff = before.weeks.some((week) => owns(week) && week > currentWeek && !own[week]);
  if (tookOff) return { texts, weeks };
  // New weeks are like the rest of the class, so also in what the user changed about it.
  const ownTime = app.weekday !== before.weekday || app.start !== before.start || app.end !== before.end;
  for (const week of after.weeks) {
    if (was[week] || own[week] || !owns(week)) continue;
    const usual = inWeek({ ...after, oneOffs: {} }, week);
    const mine = inWeek({ ...app, oneOffs: {} }, week);
    const time = ownTime && sameTime(is[week], usual) ? mine : is[week];
    weeks[week] = { date: time.date, start: time.start, end: time.end, room: app.room !== before.room && is[week].room === usual.room ? mine.room : is[week].room };
  }
  return { texts, weeks };
}

/** Writes single weeks down as a class: what most of them have is the usual, the rest are changes to it. */
export function asClass(texts: Texts, weeks: AppWeeks, usual?: Pick<ClassVersion, "weekday" | "start" | "end" | "room">): ClassVersion & { oneOffs: Record<string, OneOff | null> } {
  const list = Object.keys(weeks).sort();
  const counts = new Map<string, { base: Pick<ClassVersion, "weekday" | "start" | "end" | "room">; count: number }>();
  const add = (base: Pick<ClassVersion, "weekday" | "start" | "end" | "room">, count: number) => {
    const key = JSON.stringify([base.weekday, base.start, base.end, base.room]);
    counts.set(key, { base, count: (counts.get(key)?.count ?? 0) + count });
  };
  // Given first, so it wins a tie.
  if (usual) add(usual, 0);
  for (const week of list) {
    const one = weeks[week];
    if (one !== "off" && startOfWeek(one.date) === week) add({ weekday: WEEKDAYS[weekdayIndex(one.date)], start: one.start, end: one.end, room: one.room }, 1);
  }
  const first = Object.values(weeks).find((one) => one !== "off");
  const found = [...counts.values()].reduce<{ base: Pick<ClassVersion, "weekday" | "start" | "end" | "room">; count: number } | undefined>((best, one) => (best && best.count >= one.count ? best : one), undefined);
  const base = found?.base ?? { weekday: WEEKDAYS[first ? weekdayIndex(first.date) : 0], start: first?.start ?? "09:00", end: first?.end ?? "10:00", room: first?.room ?? "" };
  const oneOffs: Record<string, OneOff | null> = {};
  for (const week of list) {
    const one = weeks[week];
    if (one !== "off") oneOffs[week] = oneOffOf(base, week, one);
  }
  return { ...pickTexts(texts), weekday: base.weekday, start: base.start, end: base.end, room: base.room, weeks: list, oneOffs };
}

export const pickTexts = ({ title, moduleCode, kind, lecturer }: Texts): Texts => ({ title, moduleCode, kind, lecturer });

/** The year a term belongs to, from August on. */
const termYear = (date: string) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) >= 8 ? 0 : 1);

/**
 * The Mondays that count as week 1, if the college numbers its weeks: "Week Range: 4-16" in an event's
 * description. Only a Monday that fits every event of its year is believed.
 */
export function findWeekOnes(events: { date: string; description: string }[]): string[] {
  const years = new Map<number, { total: number; votes: Map<string, number> }>();
  for (const { date, description } of events) {
    const numbers = parseWeeks(/\bweek (?:range|s|numbers?)\s*:[^\S\n]*([^\n]+)/i.exec(description)?.[1].trim() ?? "");
    if (!numbers) continue;
    const year = years.get(termYear(date)) ?? { total: 0, votes: new Map() };
    years.set(termYear(date), year);
    year.total++;
    for (const number of numbers) {
      const monday = addDays(startOfWeek(date), -7 * (number - 1));
      year.votes.set(monday, (year.votes.get(monday) ?? 0) + 1);
    }
  }
  return [...years.values()]
    .flatMap(({ total, votes }) => {
      const fitting = [...votes].filter(([, count]) => count === total);
      return fitting.length === 1 ? [fitting[0][0]] : [];
    })
    .sort();
}

/** The week 1 a class counts from: the last one before it starts. */
export const weekOneFor = (weekOnes: string[], firstWeek: string) => weekOnes.filter((monday) => monday <= firstWeek).sort().at(-1) ?? firstWeek;

/** The weeks of a class as the app stores them. Numbers count from `weekOne`, or from its own first week if they'd be out of range. */
export function scheduleOf(weeks: string[], weekday: Weekday, weekOne: string): Pick<ClassSchedule, "validFrom" | "validUntil" | "weekOne" | "weekRule" | "weeks" | "excludedDates"> {
  const first = weeks[0];
  const final = weeks.at(-1)!;
  const origin = weekNumber(first, weekOne) < 1 || weekNumber(final, weekOne) > MAX_WEEK ? first : weekOne;
  const numbers = weeks.map((week) => weekNumber(week, origin));
  const every = (step: number) => numbers.every((number, i) => i === 0 || number === numbers[i - 1] + step);
  const weekRule = every(1) ? "all" : every(2) ? (numbers[0] % 2 === 0 ? "even" : "odd") : "custom";
  const planned = dateInWeek(final, weekday);
  const friday = addDays(final, 4);
  return {
    validFrom: dateInWeek(first, weekday),
    // The end of that week, so moving the class to a later day doesn't lose it.
    validUntil: planned > friday ? planned : friday,
    weekOne: origin,
    weekRule,
    weeks: weekRule === "custom" ? numbers : [],
    excludedDates: [],
  };
}
