import { describe, expect, it } from "vitest";
import { dayLabel, fullDate, hoursAndMinutes, longDate, shortDate, timeAgo } from "@/lib/dates";

const NOW = Date.parse("2026-12-13T21:40:00Z");

describe("dates", () => {
  it("writes dates without commas and with three-letter months", () => {
    expect(shortDate("2026-12-07")).toBe("Mon 7 Dec");
    expect(shortDate("2026-09-14")).toBe("Mon 14 Sep");
    expect(longDate("2026-12-13")).toBe("Sunday 13 December");
    expect(fullDate("2026-09-02")).toBe("2 Sep 2026");
  });

  it("names days relative to now", () => {
    expect(dayLabel("2026-12-13", NOW)).toBe("Today");
    expect(dayLabel("2026-12-12", NOW)).toBe("Yesterday");
    expect(dayLabel("2026-12-11", NOW)).toBe("Fri 11 Dec");
    expect(dayLabel("2025-12-11", NOW)).toBe("11 Dec 2025");
  });

  it.each([
    ["2026-12-13T21:39:40Z", "just now"],
    ["2026-12-13T21:20:00Z", "20 min ago"],
    ["2026-12-13T08:02:00Z", "today 08:02"],
    ["2026-12-12T19:44:00Z", "yesterday 19:44"],
    ["2026-12-11T09:12:00Z", "Fri 11 Dec 09:12"],
    // Summer time: 23:30 UTC is already the next day in Dublin.
    ["2026-07-01T23:30:00Z", "Thu 2 Jul 00:30"],
  ])("%s was %s", (iso, label) => {
    expect(timeAgo(iso, NOW)).toBe(label);
  });

  it("writes the time left in a day", () => {
    expect(hoursAndMinutes(380)).toBe("6 h 20 m");
    expect(hoursAndMinutes(125)).toBe("2 h 05 m");
    expect(hoursAndMinutes(20)).toBe("20 m");
  });
});
