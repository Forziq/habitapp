import { describe, expect, it } from "vitest";
import { dayFor, dublinInstant } from "@/lib/day";
import { firstOccurrence, followDate, nextDate, nextOccurrence, ordinal, recurrenceLabel, sameRule, type Recurrence } from "@/lib/recurrence";

const daily: Recurrence = { type: "daily" };
const days = (weekdays: number): Recurrence => ({ type: "weekdays", weekdays });
const monthly = (day: number): Recurrence => ({ type: "monthly", day });
const every = (n: number): Recurrence => ({ type: "interval", days: n });
const MON_WED = 0b0000101;

/** The next `count` dates after `from`. */
const run = (rule: Recurrence, from: string, count: number) => {
  const dates: string[] = [];
  for (let date = from; dates.length < count; ) dates.push((date = nextDate(rule, date)));
  return dates;
};

describe("nextDate", () => {
  it("daily crosses month and year ends", () => {
    expect(nextDate(daily, "2026-12-31")).toBe("2027-01-01");
    expect(nextDate(daily, "2028-02-28")).toBe("2028-02-29");
    expect(nextDate(daily, "2027-02-28")).toBe("2027-03-01");
  });

  it("set weekdays go to the next chosen day, also from a day that isn't one", () => {
    // 2026-12-14 is a Monday.
    expect(run(days(MON_WED), "2026-12-14", 3)).toEqual(["2026-12-16", "2026-12-21", "2026-12-23"]);
    expect(nextDate(days(MON_WED), "2026-12-18")).toBe("2026-12-21");
    expect(nextDate(days(1), "2026-12-14")).toBe("2026-12-21");
  });

  it("monthly clamps to the month's end and goes back to its own day", () => {
    expect(run(monthly(31), "2026-12-31", 5)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
    expect(run(monthly(30), "2027-01-30", 2)).toEqual(["2027-02-28", "2027-03-30"]);
  });

  it("monthly uses 29 February in leap years only", () => {
    expect(nextDate(monthly(29), "2028-01-29")).toBe("2028-02-29");
    expect(nextDate(monthly(29), "2027-01-29")).toBe("2027-02-28");
    expect(nextDate(monthly(31), "2028-02-01")).toBe("2028-02-29");
  });

  it("monthly uses the same month when its day is still to come", () => {
    expect(nextDate(monthly(15), "2026-12-13")).toBe("2026-12-15");
    expect(nextDate(monthly(15), "2026-12-15")).toBe("2027-01-15");
  });

  it("every N days counts from the date", () => {
    expect(run(every(14), "2026-12-18", 2)).toEqual(["2027-01-01", "2027-01-15"]);
    expect(nextDate(every(365), "2027-03-01")).toBe("2028-02-29");
  });
});

describe("clock changes", () => {
  it("doesn't skip or repeat a day, and keeps the time on the clock", () => {
    // Clocks go forward on 28 March 2027 and back on 31 October 2027.
    for (const [from, to] of [["2027-03-27", "2027-03-28"], ["2027-03-28", "2027-03-29"], ["2027-10-30", "2027-10-31"], ["2027-10-31", "2027-11-01"]]) {
      expect(nextDate(daily, from)).toBe(to);
    }
    const at = (date: string) => dublinInstant(date, "09:00").toISOString();
    expect(at("2027-03-27")).toBe("2027-03-27T09:00:00.000Z");
    expect(at(nextDate(daily, "2027-03-27"))).toBe("2027-03-28T08:00:00.000Z");
    expect(at(nextDate(daily, "2027-10-30"))).toBe("2027-10-31T09:00:00.000Z");
  });
});

describe("nextOccurrence", () => {
  it("follows the due date when a task is done early or on the day", () => {
    expect(nextOccurrence(days(1), "2026-12-21", "2026-12-17")).toBe("2026-12-28");
    expect(nextOccurrence(daily, "2026-12-13", "2026-12-13")).toBe("2026-12-14");
  });

  it("leaves out missed dates but still offers today's", () => {
    expect(nextOccurrence(daily, "2026-12-08", "2026-12-13")).toBe("2026-12-13");
    expect(nextOccurrence(every(3), "2026-12-01", "2026-12-12")).toBe("2026-12-13");
    expect(nextOccurrence(monthly(31), "2026-08-31", "2026-12-13")).toBe("2026-12-31");
  });

  it("at 01:30 works from the app's day, which hasn't ended", () => {
    const today = dayFor(new Date("2026-12-14T01:30:00Z"), 4);
    expect(today).toBe("2026-12-13");
    expect(nextOccurrence(daily, "2026-12-12", today)).toBe("2026-12-13");
    expect(nextOccurrence(daily, "2026-12-12", dayFor(new Date("2026-12-14T04:00:00Z"), 4))).toBe("2026-12-14");
  });
});

describe("firstOccurrence", () => {
  it("is today when the rule falls on it, otherwise the next date it does", () => {
    // 2026-12-13 is a Sunday.
    expect(firstOccurrence(daily, "2026-12-13")).toBe("2026-12-13");
    expect(firstOccurrence(every(14), "2026-12-13")).toBe("2026-12-13");
    expect(firstOccurrence(days(0b1000000), "2026-12-13")).toBe("2026-12-13");
    expect(firstOccurrence(days(MON_WED), "2026-12-13")).toBe("2026-12-14");
    expect(firstOccurrence(monthly(13), "2026-12-13")).toBe("2026-12-13");
    expect(firstOccurrence(monthly(31), "2027-02-28")).toBe("2027-02-28");
    expect(firstOccurrence(monthly(1), "2026-12-13")).toBe("2027-01-01");
  });
});

describe("followDate", () => {
  it("moves a single weekday or day of the month along with the date", () => {
    expect(followDate(days(1), "2026-12-14", "2026-12-16")).toEqual(days(0b100));
    expect(followDate(monthly(14), "2026-12-14", "2026-12-16")).toEqual(monthly(16));
    expect(followDate(monthly(31), "2027-02-28", "2027-03-02")).toEqual(monthly(2));
  });

  it("leaves everything else alone", () => {
    expect(followDate(days(MON_WED), "2026-12-14", "2026-12-15")).toEqual(days(MON_WED));
    expect(followDate(monthly(5), "2026-12-14", "2026-12-16")).toEqual(monthly(5));
    expect(followDate(daily, "2026-12-14", "2026-12-16")).toEqual(daily);
    expect(followDate(days(1), null, "2026-12-16")).toEqual(days(1));
  });
});

describe("labels", () => {
  it.each([
    [daily, "Every day"],
    [days(127), "Every day"],
    [days(MON_WED), "Every Mon, Wed"],
    [days(0b0011111), "Every Mon to Fri"],
    [monthly(1), "Monthly on the 1st"],
    [monthly(31), "Monthly on the 31st"],
    [every(3), "Every 3 days"],
    [every(7), "Every week"],
    [every(14), "Every 2 weeks"],
  ])("%j is %s", (rule, label) => expect(recurrenceLabel(rule)).toBe(label));

  it("ordinals", () => expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd"]));

  it("compares rules by value", () => {
    expect(sameRule(days(3), days(3))).toBe(true);
    expect(sameRule(days(3), days(4))).toBe(false);
    expect(sameRule(daily, null)).toBe(false);
    expect(sameRule(null, null)).toBe(true);
  });
});
