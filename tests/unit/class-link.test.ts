import { describe, expect, it } from "vitest";
import { asClass, describeEvent, findWeekOnes, followLink, groupEvents, matchClasses, scheduleOf, upcoming, weekOneFor, withWeeks, type AppClass, type LinkClass, type LinkEvent } from "@/lib/class-link";
import { runsOn, type ClassSchedule } from "@/lib/classes";
import { addDays } from "@/lib/day";

const MONDAY = "2027-01-25";
/** The Monday of a week of term, counted from 1. */
const week = (number: number) => addDays(MONDAY, (number - 1) * 7);
const weeks = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => week(first + i));

let uid = 0;
/** Events of Databases, on Mondays at 9 unless told otherwise. `day` counts from Monday. */
const events = (numbers: number[], change: Partial<LinkEvent> & { day?: number } = {}): LinkEvent[] =>
  numbers.map((number) => {
    const { day = 0, ...rest } = change;
    return { uid: `u${++uid}`, moduleCode: "CMPU2007", title: "Databases", kind: "lecture", lecturer: "Aoife Byrne", start: "09:00", end: "11:00", room: "A-101", date: addDays(week(number), day), ...rest };
  });
const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

const databases = (change: Partial<LinkClass> = {}): LinkClass => ({
  moduleCode: "CMPU2007",
  title: "Databases",
  kind: "lecture",
  lecturer: "Aoife Byrne",
  weekday: "monday",
  start: "09:00",
  end: "11:00",
  room: "A-101",
  weeks: weeks(1, 12),
  oneOffs: {},
  uids: ["a"],
  ...change,
});
const inApp = (change: Partial<AppClass> = {}): AppClass => ({ ...databases(), ...change });
const usual = { newDate: null, newStart: null, newEnd: null, newRoom: null };

describe("describeEvent", () => {
  const read = (title: string, rest: { description?: string; categories?: string[]; location?: string } = {}) => describeEvent({ title, description: "", categories: [], location: "", ...rest });

  it.each([
    ["CMPU2007 Databases - Lecture", "CMPU2007", "Databases", "lecture"],
    ["Databases (Lab)", "", "Databases", "lab"],
    ["Databases Lecture", "", "Databases", "lecture"],
    ["CMPU 2007: Databases: Tutorial Group B", "CMPU 2007", "Databases", "tutorial"],
    ["Lab 2 / Web Development / CMPU1234", "CMPU1234", "Web Development", "lab"],
    ["CMPU 2007(10001C)/Databases & Design/Lec/Sem1", "CMPU 2007", "Databases & Design", "lecture"],
    ["CMPU 2007(10001C)/Databases/lab/Sem1&2", "CMPU 2007", "Databases", "lab"],
    ["CMPU 2007(10001C)/Databases/Sem2", "CMPU 2007", "Databases", "other"],
    ["CMPU2007 (Lab) Databases", "CMPU2007", "Databases", "lab"],
    ["Laboratory Safety", "", "Laboratory Safety", "other"],
    ["Object-Oriented Programming", "", "Object-Oriented Programming", "other"],
    ["CMPU2007", "CMPU2007", "CMPU2007", "other"],
    ["", "", "Class", "other"],
  ])("reads %j", (text, moduleCode, title, kind) => {
    expect(read(text)).toMatchObject({ moduleCode, title, kind });
  });

  it("looks in the description and categories for what the title doesn't say", () => {
    expect(read("Databases", { description: "Module: CMPU2007 Databases\nEvent type: Practical\nStaff: A. Person", location: " Central Quad, CQ-104 " })).toEqual({ moduleCode: "CMPU2007", title: "Databases", kind: "lab", lecturer: "A. Person", room: "Central Quad, CQ-104" });
    expect(read("Databases", { categories: ["Lecture"] }).kind).toBe("lecture");
  });

  it.each([
    ["Staff: Byrne, Aoife\t", "Aoife Byrne"],
    ["Week Range: 4-16\nStaff: Byrne, Aoife; Ó Briain, Tom\nRoom: A", "Aoife Byrne, Tom Ó Briain"],
    ["Lecturer: Aoife Byrne", "Aoife Byrne"],
    ["Staff: Byrne, Aoife, Walsh, Tom", "Byrne, Aoife, Walsh, Tom"],
    ["Staff: \nWeek Range: 4-16", ""],
    ["Ask the staff: nobody knows", ""],
  ])("reads the lecturer in %j", (description, lecturer) => expect(read("Databases", { description }).lecturer).toBe(lecturer));

  it("leaves out how many seats a room has", () => {
    expect(["A-101 (C30)", "A-101/2 (L50)", "A-075 Design Lab (T127)", "Hall (North)"].map((location) => read("x", { location }).room)).toEqual(["A-101", "A-101/2", "A-075 Design Lab", "Hall (North)"]);
  });

  it("doesn't take the next line for a value that's missing", () => {
    expect(read("Databases", { description: "Module:\nCMPU2007\nType:\nLab" })).toMatchObject({ moduleCode: "", kind: "other" });
  });

  it("cuts text to what a class can hold", () => {
    const { title, room } = read("x".repeat(300), { location: "y".repeat(300) });
    expect([title.length, room.length]).toEqual([100, 60]);
  });
});

describe("groupEvents", () => {
  it("makes one class of events that repeat, however often the link lists them", () => {
    const list = [...events(range(1, 6)), ...events(range(8, 12)), ...events([1])];
    expect(groupEvents(list)).toMatchObject([{ title: "Databases", weekday: "monday", weeks: [...weeks(1, 6), ...weeks(8, 12)], oneOffs: {} }]);
  });

  it("takes a stray week for a change to the class it stands in for", () => {
    const wednesday = { day: 2, start: "14:00", end: "16:00" };
    const list = [...events(range(1, 12)), ...events([1, 2, 3, 4, 6, 7, 8], wednesday), ...events([5], { day: 3, start: "15:00", end: "17:00", room: "B-1" })];
    const [monday, second, ...rest] = groupEvents(list);
    expect(rest).toEqual([]);
    expect(monday.oneOffs).toEqual({});
    expect(second.weeks).toEqual(weeks(1, 8));
    expect(second.oneOffs).toEqual({ [week(5)]: { newDate: addDays(week(5), 3), newStart: "15:00", newEnd: "17:00", newRoom: "B-1" } });
  });

  it("has one lecturer for a class, whoever stood in for a week", () => {
    expect(groupEvents([...events([1], { lecturer: "Tom Walsh" }), ...events(range(2, 12))])).toMatchObject([{ lecturer: "Aoife Byrne", weeks: weeks(1, 12) }]);
  });

  it("keeps two terms of a year together, and the same place next year apart", () => {
    const years = groupEvents(events([...range(4, 16), ...range(23, 30), ...range(56, 68)]));
    expect(years.map((item) => item.weeks.length)).toEqual([21, 13]);
  });

  it("keeps rooms that alternate, and an extra class in a week that has one, as classes of their own", () => {
    expect(groupEvents([...events([1, 3, 5, 7]), ...events([2, 4, 6, 8], { room: "B-204" })])).toHaveLength(2);
    expect(groupEvents([...events(range(1, 5)), ...events([3], { day: 4 })])).toHaveLength(2);
  });
});

describe("upcoming", () => {
  it("leaves out what has started, by the time it's really on that week", () => {
    const item = databases({ weeks: weeks(1, 3), oneOffs: { [week(1)]: { ...usual, newDate: addDays(week(1), 2) } } });
    expect(upcoming(item, { date: addDays(MONDAY, 1), time: "12:00" }).weeks).toEqual(weeks(1, 3));
    expect(upcoming(item, { date: week(2), time: "08:59" }).weeks).toEqual(weeks(2, 3));
    const later = upcoming(item, { date: week(2), time: "09:00" });
    expect(later.weeks).toEqual([week(3)]);
    expect(later.oneOffs).toEqual({});
  });
});

describe("matchClasses", () => {
  it("finds the same classes again when every id is new", () => {
    const old = groupEvents([...events(range(1, 12)), ...events(range(1, 12), { kind: "lab", day: 2 })]);
    const now = groupEvents([...events(range(1, 12), { kind: "lab", day: 2 }), ...events(range(1, 12))]);
    const matches = matchClasses(old, now);
    expect(matches).toHaveLength(2);
    for (const { before, after } of matches) expect({ ...after, uids: [] }).toEqual({ ...before, uids: [] });
  });

  it("isn't misled by ids that are numbered afresh", () => {
    const old = [databases({ uids: ["1"] }), databases({ title: "Networks", moduleCode: "CMPU3000", start: "14:00", end: "15:00", uids: ["2"] })];
    const matches = matchClasses(old, [databases({ title: "Networks", moduleCode: "CMPU3000", start: "14:00", end: "15:00", uids: ["1"] })]);
    expect(matches.map(({ old: index, after }) => [index, after?.title])).toEqual([[1, "Networks"], [0, undefined]]);
  });

  it("follows a class to another time, and a new title by its id", () => {
    expect(matchClasses([databases()], [databases({ weekday: "tuesday", start: "12:00", end: "14:00", uids: ["z"] })])).toMatchObject([{ old: 0, split: false, after: { weekday: "tuesday" } }]);
    expect(matchClasses([databases()], [databases({ title: "Databases 2", start: "10:00" })])).toMatchObject([{ old: 0, after: { title: "Databases 2" } }]);
  });

  it("splits a class when only some weeks changed, and joins it again", () => {
    const early = databases({ weeks: weeks(1, 5) });
    const late = databases({ weeks: weeks(6, 12), room: "B-204" });
    expect(matchClasses([databases()], [early, late])).toEqual([
      { old: 0, split: false, before: databases({ weeks: weeks(1, 5) }), after: early },
      { old: 0, split: true, before: databases({ weeks: weeks(6, 12) }), after: late },
    ]);
    expect(matchClasses([early, late], [databases()])).toEqual([
      { old: 0, split: false, before: early, after: early },
      { old: 1, split: false, before: late, after: databases({ weeks: weeks(6, 12) }) },
    ]);
  });

  it("sees no change in the last weeks of term, when the link has dropped the rest", () => {
    const changed = { [week(11)]: { ...usual, newDate: addDays(week(11), 3) }, [week(12)]: { ...usual, newRoom: "B-1" } };
    const old = databases({ oneOffs: changed });
    const feed = [...events([10]), ...events([11], { day: 3 }), ...events([12], { room: "B-1" })];
    for (const first of [10, 11, 12]) {
      const at = { date: week(first), time: "08:00" };
      const matches = matchClasses([upcoming(old, at)], groupEvents(feed.filter((event) => event.date >= at.date)));
      expect(matches).toHaveLength(1);
      expect({ ...matches[0].after, uids: [] }).toEqual({ ...matches[0].before, uids: [] });
    }
  });

  it("says what is new and what is gone, but not what is over", () => {
    const over = databases({ title: "Maths", weeks: [] });
    expect(matchClasses([databases(), over], [databases({ title: "Networks", moduleCode: "", uids: ["n"], start: "16:00" })])).toMatchObject([
      { old: 0, after: null },
      { old: null, before: null, after: { title: "Networks" } },
    ]);
  });
});

describe("followLink", () => {
  const follow = (after: Partial<LinkClass>, app: Partial<AppClass> = {}) => {
    const { texts, weeks: list } = followLink(databases(), databases(after), inApp(app), { currentWeek: addDays(MONDAY, -7) });
    return { texts, weeks: list, class: asClass({ ...inApp(app), ...texts }, list, inApp(app)) };
  };

  it("changes nothing when the link says the same, whatever the user changed", () => {
    const own = { room: "C-1", weeks: weeks(1, 4), oneOffs: { [week(2)]: "off" as const } };
    expect(follow({}, own)).toMatchObject({ texts: {}, class: { room: "C-1", weeks: weeks(1, 4) } });
    expect(follow({}, own).weeks[week(2)]).toBe("off");
  });

  it("takes over what the user left alone, and leaves what they changed", () => {
    const after = { title: "Databases 2", room: "B-204", start: "10:00", end: "12:00" };
    expect(follow(after).class).toMatchObject(after);
    expect(follow(after, { room: "C-1" }).class).toMatchObject({ ...after, room: "C-1" });
    expect(follow(after, { title: "DB", start: "08:00" }).class).toMatchObject({ title: "DB", start: "08:00", end: "11:00", room: "B-204" });
  });

  it("takes weeks off and adds them as the user has the class, unless they ended it early", () => {
    const after = { weeks: [...weeks(1, 4), ...weeks(6, 13)] };
    expect(follow(after).class.weeks).toEqual(after.weeks);
    expect(follow(after, { room: "C-1" }).weeks[week(13)]).toMatchObject({ room: "C-1", start: "09:00" });
    expect(follow(after, { weeks: weeks(1, 8) }).class.weeks).toEqual([...weeks(1, 4), ...weeks(6, 8)]);
  });

  it("keeps a class or a week the user changed when the link drops it", () => {
    expect(follow({ weeks: [] }).class.weeks).toEqual([]);
    expect(follow({ weeks: [] }, { room: "C-1" }).class.weeks).toEqual(weeks(1, 12));
    const moved = { oneOffs: { [week(5)]: { ...usual, newStart: "08:00" } } };
    expect(follow({ weeks: weeks(1, 4) }, moved).class.weeks).toEqual(weeks(1, 5));
  });

  it("compares single weeks on their own", () => {
    const after = { oneOffs: { [week(3)]: { ...usual, newRoom: "B-1" } } };
    expect(follow(after).class.oneOffs[week(3)]).toEqual({ ...usual, newRoom: "B-1" });
    expect(follow(after, { oneOffs: { [week(3)]: { ...usual, newRoom: "Mine" } } }).weeks[week(3)]).toMatchObject({ room: "Mine" });
  });
});

describe("findWeekOnes", () => {
  const numbered = (numbers: number[], weekRange: string, monday = MONDAY) => numbers.map((number) => ({ date: addDays(monday, (number - 1) * 7 + 2), description: `Module: CMPU 2007\nWeek Range: ${weekRange}\t\n` }));

  it("works out week 1 from the college's own numbers, for each year", () => {
    const first = [...numbered(range(4, 16), "4-16", "2025-08-25"), ...numbered([23, 24, 33], "23-30, 33-37", "2025-08-25")];
    const second = numbered(range(4, 16), "4-16", "2026-08-24");
    expect(findWeekOnes([...first, ...second])).toEqual(["2025-08-25", "2026-08-24"]);
    expect(weekOneFor(["2025-08-25", "2026-08-24"], "2026-01-26")).toBe("2025-08-25");
    expect(weekOneFor(["2026-08-24"], "2026-01-26")).toBe("2026-01-26");
  });

  it("believes no number that could be read in two ways, or that doesn't fit every event", () => {
    expect(findWeekOnes(numbered([16], "4-16", "2026-08-24"))).toEqual([]);
    expect(findWeekOnes([...numbered(range(4, 16), "4-16", "2026-08-24"), ...numbered([2], "40", "2026-08-24")])).toEqual([]);
    expect(findWeekOnes([{ date: "2026-09-14", description: "Week Range: all" }])).toEqual([]);
  });
});

describe("scheduleOf", () => {
  const onWeeks = (schedule: ReturnType<typeof scheduleOf>, weekday: ClassSchedule["weekday"], day: number) =>
    weeks(1, 60).filter((one) => runsOn({ id: 1, weekday, start: "", end: "", room: "", ...schedule }, addDays(one, day)));

  it.each([
    ["all", weeks(2, 9)],
    ["odd", [1, 3, 5].map(week)],
    ["even", [2, 4, 6].map(week)],
    ["custom", [...weeks(1, 6), ...weeks(8, 13)]],
    ["all", [week(4)]],
    ["custom", [week(3), ...weeks(50, 55)]],
  ])("writes weeks down as %s and gets the same weeks back", (rule, list) => {
    const schedule = scheduleOf(list, "saturday", MONDAY);
    expect(schedule.weekRule).toBe(rule);
    expect(onWeeks(schedule, "saturday", 5)).toEqual(list);
    expect(withWeeks(databases(), list).weeks).toEqual(list);
  });

  it("still covers the last week after the class moves to Friday", () => {
    expect(onWeeks(scheduleOf(weeks(1, 4), "monday", MONDAY), "friday", 4)).toEqual(weeks(1, 4));
  });
});
