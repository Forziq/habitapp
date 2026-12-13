import { describe, expect, it } from "vitest";
import {
  addDays,
  appDayInstant,
  dayClock,
  dayFor,
  daysBetween,
  dublinInstant,
  dublinParts,
  isValidDate,
  startOfWeek,
  weekdayIndex,
} from "@/lib/day";

const at = (iso: string, hour = 4) => dayFor(new Date(iso), hour);

describe("dayFor", () => {
  it.each([
    ["2026-01-15T01:30:00Z", "2026-01-14"],
    ["2026-01-15T04:00:00Z", "2026-01-15"],
    ["2026-01-15T03:59:00Z", "2026-01-14"],
    ["2026-01-15T23:59:00Z", "2026-01-15"],
  ])("dayEndHour 4: %s -> %s", (iso, expected) => {
    expect(at(iso)).toBe(expected);
  });

  it("dayEndHour 0 switches at midnight", () => {
    expect(at("2026-01-15T00:00:00Z", 0)).toBe("2026-01-15");
    expect(at("2026-01-14T23:59:00Z", 0)).toBe("2026-01-14");
  });

  it("handles summer time", () => {
    expect(at("2026-07-01T02:59:00Z")).toBe("2026-06-30");
    expect(at("2026-07-01T03:00:00Z")).toBe("2026-07-01");
    expect(at("2026-06-30T23:30:00Z", 4)).toBe("2026-06-30");
    expect(at("2026-06-30T23:30:00Z", 0)).toBe("2026-07-01");
  });

  it("handles DST start", () => {
    expect(at("2026-03-29T00:30:00Z")).toBe("2026-03-28");
    expect(at("2026-03-29T02:30:00Z")).toBe("2026-03-28");
    expect(at("2026-03-29T03:00:00Z")).toBe("2026-03-29");
  });

  it("handles DST end", () => {
    expect(at("2026-10-25T00:30:00Z")).toBe("2026-10-24");
    expect(at("2026-10-25T01:30:00Z")).toBe("2026-10-24");
    expect(at("2026-10-25T03:59:00Z")).toBe("2026-10-24");
    expect(at("2026-10-25T04:00:00Z")).toBe("2026-10-25");
  });
});

describe("dublinParts", () => {
  it("returns Dublin wall clock", () => {
    expect(dublinParts(new Date("2026-07-01T12:05:00Z"))).toEqual({
      date: "2026-07-01",
      hour: 13,
      minute: 5,
    });
  });
});

describe("addDays", () => {
  it.each([
    ["2026-01-31", 1, "2026-02-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2026-03-01", -1, "2026-02-28"],
    ["2026-03-28", 1, "2026-03-29"],
  ])("%s %i -> %s", (date, n, expected) => {
    expect(addDays(date, n)).toBe(expected);
  });
});

describe("daysBetween", () => {
  it("counts forwards and backwards", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-03-30", "2026-03-28")).toBe(-2);
  });
});

describe("weekdayIndex and startOfWeek", () => {
  it("indexes Monday as 0 and Sunday as 6", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0);
    expect(weekdayIndex("2026-12-13")).toBe(6);
  });

  it("finds the Monday of the week", () => {
    expect(startOfWeek("2026-12-13")).toBe("2026-12-07");
    expect(startOfWeek("2026-12-07")).toBe("2026-12-07");
    expect(startOfWeek("2026-12-13", "sunday")).toBe("2026-12-13");
    expect(startOfWeek("2026-12-12", "sunday")).toBe("2026-12-06");
  });
});

describe("isValidDate", () => {
  it("accepts real dates", () => {
    expect(isValidDate("2028-02-29")).toBe(true);
  });

  it.each(["2026-02-29", "2026-13-01", "2026-1-01", "", "abc"])(
    "rejects %j",
    (value) => {
      expect(isValidDate(value)).toBe(false);
    },
  );
});

describe("dublinInstant and appDayInstant", () => {
  it("uses GMT in winter and IST in summer", () => {
    expect(dublinInstant("2026-12-11", "18:00").toISOString()).toBe("2026-12-11T18:00:00.000Z");
    expect(dublinInstant("2026-07-01", "09:00").toISOString()).toBe("2026-07-01T08:00:00.000Z");
  });

  it("puts times before the day end on the next calendar date", () => {
    expect(appDayInstant("2026-12-11", "01:00", 4).toISOString()).toBe("2026-12-12T01:00:00.000Z");
    expect(appDayInstant("2026-12-11", "08:00", 4).toISOString()).toBe("2026-12-11T08:00:00.000Z");
  });
});

describe("dayClock", () => {
  const clock = (iso: string, hour = 4) => dayClock(new Date(iso), hour);

  it("says how far through the day it is", () => {
    const evening = clock("2026-12-13T21:40:00Z");
    expect(evening).toMatchObject({ day: "2026-12-13", time: "21:40", minutesLeft: 380, pastMidnight: false });
    expect(evening.fraction).toBeCloseTo(0.736, 3);
  });

  it("stays on the same day past midnight", () => {
    expect(clock("2026-12-14T01:30:00Z")).toMatchObject({ day: "2026-12-13", time: "01:30", minutesLeft: 150, pastMidnight: true });
  });

  it("starts again when the day ends", () => {
    expect(clock("2026-12-14T04:00:00Z")).toMatchObject({ day: "2026-12-14", fraction: 0, minutesLeft: 1440, pastMidnight: false });
    expect(clock("2026-12-14T00:00:00Z", 0)).toMatchObject({ day: "2026-12-14", fraction: 0, pastMidnight: false });
  });

  it("counts the real length of days with a clock change", () => {
    // Clocks go forward on 28 March 2027 at 01:00, so the app day of the 27th has 23 hours.
    expect(clock("2027-03-27T04:00:00Z").minutesLeft).toBe(23 * 60);
    expect(clock("2027-10-30T03:00:00Z").minutesLeft).toBe(25 * 60);
  });
});
