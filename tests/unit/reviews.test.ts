import { describe, expect, it } from "vitest";
import { addDays, weekdayIndex } from "@/lib/day";
import type { DayState, HabitDay } from "@/lib/habits";
import {
  brokenAfterSkip,
  dayPart,
  energyByPart,
  habitPatterns,
  missedWeekdays,
  moneyWeeks,
  monthToReview,
  moodPattern,
  pushedPatterns,
  sleepPattern,
  spendingPattern,
  standouts,
  stuckByType,
  stuckPattern,
  topReason,
  weekToReview,
} from "@/lib/reviews";

/** Days in a row from a Monday, one letter each: d done, m missed, s skipped, p part done, . not due. */
const FROM = "2026-11-30";
const STATES: Record<string, DayState> = { d: "done", m: "missed", s: "skipped", p: "part", ".": "off" };
const days = (marks: string): HabitDay[] => [...marks.replaceAll(" ", "")].map((mark, i) => ({ date: addDays(FROM, i), value: mark === "d" ? 1 : 0, scheduled: "dmp".includes(mark), state: STATES[mark] }));
const LATER = "2027-02-01";

describe("which review is due", () => {
  it("looks back on this week from the review day on when that is late in the week", () => {
    expect(weekToReview("2026-12-26", "monday", 6)).toBe("2026-12-14");
    expect(weekToReview("2026-12-27", "monday", 6)).toBe("2026-12-21");
    expect(weekToReview("2026-12-28", "monday", 6)).toBe("2026-12-21");
    expect(weekToReview("2026-12-25", "monday", 4)).toBe("2026-12-21");
  });

  it("looks back on the week before when the review day is early in the week", () => {
    expect(weekToReview("2026-12-28", "monday", 0)).toBe("2026-12-21");
    expect(weekToReview("2027-01-03", "monday", 0)).toBe("2026-12-21");
    // Weeks from Sunday: a Sunday review is about the week that ended the day before.
    expect(weekToReview("2026-12-27", "sunday", 6)).toBe("2026-12-20");
  });

  it("offers a month in its last two days", () => {
    expect(monthToReview("2026-12-29")).toBe("2026-11");
    expect(monthToReview("2026-12-30")).toBe("2026-12");
    expect(monthToReview("2027-01-01")).toBe("2026-12");
    expect(monthToReview("2026-02-26")).toBe("2026-01");
    expect(monthToReview("2026-02-27")).toBe("2026-02");
  });
});

describe("habits that stand out", () => {
  const habit = (id: number, percent: number | null, before: number | null, due = 7) => ({ id, name: String(id), done: 0, due, percent, before });

  it("puts a habit under slipping before best, and leaves out those with nothing to compare", () => {
    const { best, slipping } = standouts([habit(1, 100, 100), habit(2, 80, 100), habit(3, 86, null), habit(4, 40, 45), habit(5, 0, 100), habit(6, null, 100)]);
    expect(best.map(({ id }) => id)).toEqual([1, 3]);
    expect(slipping.map(({ id }) => id)).toEqual([5, 2]);
  });
});

describe("missed on the same weekday", () => {
  it("needs three misses, and three in every four", () => {
    expect(missedWeekdays(days("mdddddd mdddddd ddddddd mdddddd"), LATER)).toEqual([{ weekday: 0, missed: 3, due: 4 }]);
    expect(missedWeekdays(days("mdddddd mdddddd ddddddd ddddddd"), LATER)).toEqual([]);
    expect(missedWeekdays(days("mdddddd mdddddd mdddddd ddddddd ddddddd"), LATER)).toEqual([]);
  });

  it("counts a day done in part as missed, and leaves out days off and a day that is still open", () => {
    expect(missedWeekdays(days("pdddddd mdddddd sdddddd mdddddd"), LATER)).toEqual([{ weekday: 0, missed: 3, due: 3 }]);
    expect(missedWeekdays(days("mdddddd mdddddd mdd"), addDays(FROM, 14))).toEqual([]);
  });

  it("says so when it isn't about the weekday", () => {
    expect(missedWeekdays(days("mmmmddd mmmmddd mmmmddd"), LATER)).toBe("most");
  });
});

describe("streaks that end after a skipped day", () => {
  it("finds them only when the next due day was missed", () => {
    expect(brokenAfterSkip(days("ddddsmd"), FROM, LATER)).toEqual([{ date: addDays(FROM, 5), streak: 4 }]);
    expect(brokenAfterSkip(days("ddddsdm"), FROM, LATER)).toEqual([]);
    expect(brokenAfterSkip(days("ddsmddd"), FROM, LATER)).toEqual([]);
    expect(brokenAfterSkip(days("ddds.m."), FROM, LATER)).toHaveLength(1);
  });

  it("counts the streak from before the time reviewed, and leaves today open", () => {
    expect(brokenAfterSkip(days("ddddddd sm"), addDays(FROM, 7), LATER)).toEqual([{ date: addDays(FROM, 8), streak: 7 }]);
    expect(brokenAfterSkip(days("ddddddd sm"), addDays(FROM, 9), LATER)).toEqual([]);
    expect(brokenAfterSkip(days("ddddddd sm"), FROM, addDays(FROM, 8))).toEqual([]);
  });
});

describe("patterns in words", () => {
  it("names the weekday, and links to the habit", () => {
    expect(weekdayIndex(addDays(FROM, 3))).toBe(3);
    const found = habitPatterns([{ id: 4, name: "Read", days: days("dddmddd dddmddd dddmddd dddddsm") }], { since: FROM, from: addDays(FROM, 21), today: LATER });
    expect(found).toEqual([
      { kind: "weekday", title: "Read: missed on Thursdays", detail: "3 of the last 4", href: "/habits/4" },
      { kind: "after_skip", title: "Read: stopped after a skipped day", detail: "A streak of 8 ended there", href: "/habits/4" },
    ]);
  });

  it("only names tasks put off three times or more, the most first", () => {
    expect(pushedPatterns([{ title: "A", times: 2 }, { title: "B", times: 3 }, { title: "C", times: 5 }]).map(({ title, detail }) => `${title}: ${detail}`)).toEqual(["Put off 5 times: C", "Put off 3 times: B"]);
  });

  it("compares short nights with the rest once there are enough of both", () => {
    const night = (sleepMinutes: number | null, done: number) => ({ sleepMinutes, done, due: 4 });
    const short = Array.from({ length: 4 }, () => night(330, 1));
    const long = Array.from({ length: 4 }, () => night(450, 4));
    expect(sleepPattern([...short, ...long, night(null, 0)])).toMatchObject({ kind: "short_nights", detail: "25% after under 6 hours, 100% after the rest" });
    expect(sleepPattern([...short.slice(1), ...long])).toBeNull();
    expect(sleepPattern([...short, ...long.map((one) => ({ ...one, done: 1 }))])).toBeNull();
  });

  it("compares broken rules on low days with the others", () => {
    expect(moodPattern([{ mood: 1, marked: 2, broken: 2 }, { mood: 2, marked: 3, broken: 2 }, { mood: 4, marked: 10, broken: 1 }])).toMatchObject({ detail: "80% of trades broke one, 10% on other days" });
    expect(moodPattern([{ mood: 2, marked: 4, broken: 4 }, { mood: 4, marked: 10, broken: 0 }])).toBeNull();
    expect(moodPattern([])).toBeNull();
  });

  it("names the category that grew the most, never a new or a small one", () => {
    const money = (minor: number) => `€${minor / 100}`;
    expect(spendingPattern([{ name: "Eating out", minor: 9000, before: 4000 }, { name: "Travel", minor: 30000, before: 10000 }, { name: "New", minor: 90000, before: 0 }], money, "2026-12")).toEqual({ kind: "spending", title: "More on travel", detail: "€300, €100 the month before", href: "/track/money?month=2026-12" });
    expect(spendingPattern([{ name: "Coffee", minor: 1500, before: 500 }, { name: "Rent", minor: 62000, before: 60000 }, { name: "X", minor: 9000, before: null }], money, "2026-12")).toBeNull();
  });
});

describe("energy and I'm stuck", () => {
  it("puts the hours after midnight with the evening", () => {
    expect([4, 11, 12, 17, 18, 23, 0, 3].map((hour) => dayPart(hour, 4))).toEqual(["morning", "morning", "afternoon", "afternoon", "evening", "evening", "evening", "evening"]);
    expect(energyByPart([{ hour: 9, level: "high" }, { hour: 10, level: "okay" }, { hour: 1, level: "low" }], 4)).toEqual([
      { part: "morning", level: 2.5, times: 2 },
      { part: "afternoon", level: null, times: 0 },
      { part: "evening", level: 1, times: 1 },
    ]);
  });

  it("counts reasons by kind of task and finds the usual one", () => {
    const rows = stuckByType([{ type: "Inbox", reason: "tired" }, { type: "Assignments", reason: "unclear" }, { type: "Assignments", reason: "unclear" }, { type: "Inbox", reason: "unclear" }, { type: "Assignments", reason: "bored" }]);
    expect(rows.map(({ type, total }) => [type, total])).toEqual([["Assignments", 3], ["Inbox", 2]]);
    expect(topReason(rows)).toEqual({ reason: "unclear", times: 3, total: 5 });
    expect(stuckPattern(rows)).toMatchObject({ title: "Stuck mostly when the task is unclear", detail: "3 of 5 times" });
    expect(stuckPattern(rows.slice(1))).toBeNull();
    expect(topReason([])).toBeNull();
  });
});

it("cuts a month into weeks, the first and last as long as they are in it", () => {
  const entry = (date: string, amountMinor: number, kind: "expense" | "income" = "expense") => ({ date, amountMinor, kind });
  const weeks = moneyWeeks([entry("2026-11-30", 1), entry("2026-12-01", 10), entry("2026-12-06", 20), entry("2026-12-07", 40, "income"), entry("2026-12-31", 80), entry("2027-01-01", 1)], "2026-12", "monday");
  expect(weeks).toEqual([
    { from: "2026-12-01", expense: 30, income: 0 },
    { from: "2026-12-07", expense: 0, income: 40 },
    { from: "2026-12-14", expense: 0, income: 0 },
    { from: "2026-12-21", expense: 0, income: 0 },
    { from: "2026-12-28", expense: 80, income: 0 },
  ]);
});
