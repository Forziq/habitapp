import { describe, expect, it } from "vitest";
import { assignLanes, dateInWeek, expandClasses, formatWeeks, nextWeekday, parseWeeks, runsOn, weekNumber, weeksLabel, type ClassException, type ClassSchedule } from "@/lib/classes";

// 14 September 2026 is a Monday.
const base: ClassSchedule = {
  id: 1,
  weekday: "tuesday",
  start: "10:00",
  end: "12:00",
  room: "A1",
  validFrom: "2026-09-14",
  validUntil: "2026-12-18",
  weekOne: "2026-09-14",
  weekRule: "all",
  weeks: [],
  excludedDates: [],
};
const exception = (change: Partial<ClassException>): ClassException => ({ seriesId: 1, date: "2026-09-22", kind: "moved", newDate: null, newStart: null, newEnd: null, newRoom: null, ...change });
const days = (series: ClassSchedule, from: string, to: string, exceptions: ClassException[] = []) => expandClasses([series], exceptions, from, to).map((one) => one.date);

describe("weeks", () => {
  it("counts from the week that holds week one, whatever day that is", () => {
    expect(weekNumber("2026-09-20", "2026-09-16")).toBe(1);
    expect(weekNumber("2026-09-21", "2026-09-16")).toBe(2);
    expect(weekNumber("2026-09-13", "2026-09-16")).toBe(0);
  });

  it("finds days in and after a week", () => {
    expect(dateInWeek("2026-09-20", "monday")).toBe("2026-09-14");
    expect(dateInWeek("2026-09-14", "sunday")).toBe("2026-09-20");
    expect(nextWeekday("2026-09-15", "tuesday")).toBe("2026-09-15");
    expect(nextWeekday("2026-09-16", "tuesday")).toBe("2026-09-22");
  });

  it("reads and writes week numbers", () => {
    expect(parseWeeks("1-3, 5,8 – 9")).toEqual([1, 2, 3, 5, 8, 9]);
    expect(parseWeeks("4 2 2")).toEqual([2, 4]);
    for (const wrong of ["", "0", "6-2", "1-99", "one", "1--3"]) expect(parseWeeks(wrong)).toBeNull();
    expect(formatWeeks([1, 2, 3, 5, 8, 9])).toBe("1-3, 5, 8-9");
    expect(weeksLabel({ weekRule: "custom", weeks: [4] })).toBe("Week 4");
    expect(weeksLabel({ weekRule: "odd", weeks: [] })).toBe("Odd weeks");
  });
});

describe("expandClasses", () => {
  it("runs weekly between its first and last day", () => {
    expect(days(base, "2026-09-01", "2026-09-30")).toEqual(["2026-09-15", "2026-09-22", "2026-09-29"]);
    expect(days(base, "2026-12-14", "2027-01-31")).toEqual(["2026-12-15"]);
    expect(days({ ...base, validUntil: null }, "2027-06-01", "2027-06-07")).toEqual(["2027-06-01"]);
  });

  it("keeps the day and time over both clock changes", () => {
    const all = expandClasses([{ ...base, weekday: "sunday", validUntil: null }], [], "2026-10-18", "2026-11-01");
    expect(all.map((one) => `${one.date} ${one.start}`)).toEqual(["2026-10-18 10:00", "2026-10-25 10:00", "2026-11-01 10:00"]);
    expect(days({ ...base, weekday: "sunday", validUntil: null }, "2027-03-21", "2027-04-04")).toEqual(["2027-03-21", "2027-03-28", "2027-04-04"]);
  });

  it("follows odd, even and numbered weeks", () => {
    expect(days({ ...base, weekRule: "odd" }, "2026-09-14", "2026-10-11")).toEqual(["2026-09-15", "2026-09-29"]);
    expect(days({ ...base, weekRule: "even" }, "2026-09-14", "2026-10-11")).toEqual(["2026-09-22", "2026-10-06"]);
    expect(days({ ...base, weekRule: "custom", weeks: [2, 4] }, "2026-09-14", "2026-10-11")).toEqual(["2026-09-22", "2026-10-06"]);
    // Week one stays put when the class itself starts later.
    expect(days({ ...base, weekRule: "odd", validFrom: "2026-09-21" }, "2026-09-14", "2026-10-11")).toEqual(["2026-09-29"]);
  });

  it("leaves out excluded days", () => {
    expect(runsOn({ ...base, excludedDates: ["2026-09-22"] }, "2026-09-22")).toBe(false);
    expect(days({ ...base, excludedDates: ["2026-09-22"] }, "2026-09-14", "2026-09-30")).toEqual(["2026-09-15", "2026-09-29"]);
  });

  it("marks cancelled classes and keeps them in place", () => {
    const [, second] = expandClasses([base], [exception({ kind: "cancelled" })], "2026-09-14", "2026-09-30");
    expect(second).toMatchObject({ date: "2026-09-22", status: "cancelled", start: "10:00" });
  });

  it("moves a class, also into and out of the days asked for", () => {
    const moved = [exception({ newDate: "2026-10-02", newStart: "14:00", newEnd: "16:00" })];
    expect(days(base, "2026-09-21", "2026-09-27", moved)).toEqual([]);
    expect(expandClasses([base], moved, "2026-09-28", "2026-10-04")).toMatchObject([
      { date: "2026-09-29", status: "on" },
      { date: "2026-10-02", plannedDate: "2026-09-22", start: "14:00", end: "16:00", room: "A1", status: "moved", week: 2 },
    ]);
  });

  it("ignores exceptions for days it isn't on", () => {
    expect(days(base, "2026-09-21", "2026-09-27", [exception({ date: "2026-09-23", newDate: "2026-09-24" })])).toEqual(["2026-09-22"]);
  });

  it("sorts by day, then time", () => {
    const early = { ...base, id: 2, start: "09:00", end: "10:00" };
    const monday = { ...base, id: 3, weekday: "monday" as const, start: "16:00", end: "17:00" };
    expect(expandClasses([base, early, monday], [], "2026-09-14", "2026-09-20").map((one) => one.series.id)).toEqual([3, 2, 1]);
  });
});

describe("assignLanes", () => {
  const at = (start: string, end: string) => ({ start, end });
  const lanes = (items: { start: string; end: string }[]) => assignLanes(items).map(({ item, lane, lanes: of }) => `${item.start} ${lane}/${of}`);

  it("gives classes that don't overlap the full width", () => {
    expect(lanes([at("10:00", "11:00"), at("09:00", "10:00")])).toEqual(["09:00 0/1", "10:00 0/1"]);
  });
  it("puts overlapping ones side by side and reuses a free lane", () => {
    expect(lanes([at("09:00", "12:00"), at("09:30", "10:00"), at("10:00", "11:00"), at("12:00", "13:00")])).toEqual(["09:00 0/2", "09:30 1/2", "10:00 1/2", "12:00 0/1"]);
  });
});
