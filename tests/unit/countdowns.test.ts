import { describe, expect, it } from "vitest";
import { countdownState, countdownWords, countsTo, isNear, timeLeft, type CountdownFormat } from "@/lib/countdowns";
import { dayFor } from "@/lib/day";

/** A Dublin moment given in UTC, with the app's day that ends at 04:00. */
const at = (iso: string) => ({ now: Date.parse(iso), today: dayFor(new Date(iso), 4) });
const one = (date: string, more: Partial<{ time: string; yearly: boolean; format: CountdownFormat }> = {}) => ({ date, time: null, yearly: false, format: "days" as CountdownFormat, ...more });

describe("what it counts to", () => {
  it("is the next one of a yearly countdown, with 29 February on the 28th", () => {
    const leap = one("2024-02-29", { yearly: true });
    expect(countsTo(leap, "2027-01-10")).toBe("2027-02-28");
    expect(countsTo(leap, "2027-03-01")).toBe("2028-02-29");
    const holiday = one("2026-08-01", { yearly: true });
    expect([countsTo(holiday, "2026-07-01"), countsTo(holiday, "2026-08-01"), countsTo(holiday, "2026-08-02")]).toEqual(["2026-08-01", "2026-08-01", "2027-08-01"]);
    expect(countsTo(one("2026-08-01"), "2026-09-01")).toBe("2026-08-01");
  });
});

describe("where it stands", () => {
  it("is today from midnight until the app's day ends", () => {
    const party = one("2026-12-24");
    expect(countdownState(party, at("2026-12-23T23:59:00Z"))).toBe("coming");
    // Past midnight the app is still on the 23rd, and the calendar isn't.
    expect(countdownState(party, at("2026-12-24T00:30:00Z"))).toBe("today");
    expect(countdownState(party, at("2026-12-25T03:59:00Z"))).toBe("today");
    expect(countdownState(party, at("2026-12-25T04:00:00Z"))).toBe("past");
  });
  it("waits for its time when it has one", () => {
    const flight = one("2026-12-24", { time: "18:30" });
    expect(countdownState(flight, at("2026-12-24T18:29:59Z"))).toBe("coming");
    expect(countdownState(flight, at("2026-12-24T18:30:00Z"))).toBe("today");
    expect(countdownWords(flight, at("2026-12-24T10:00:00Z"))).toBe("8 hours");
    expect(countdownWords(flight, at("2026-12-24T18:10:00Z"))).toBe("20 minutes");
  });
  it("is near by the app's days, its own day included", () => {
    const soon = { ...one("2026-12-30"), nearDays: 7 };
    expect([isNear(soon, "2026-12-22"), isNear(soon, "2026-12-23"), isNear(soon, "2026-12-30"), isNear(soon, "2026-12-31"), isNear({ ...soon, nearDays: null }, "2026-12-30")]).toEqual([false, true, true, false, false]);
  });
});

describe("what it says", () => {
  it("counts calendar days", () => {
    expect(countdownWords(one("2027-01-04"), at("2026-12-23T22:00:00Z"))).toBe("12 days");
    expect(countdownWords(one("2026-12-24"), at("2026-12-23T22:00:00Z"))).toBe("1 day");
    expect(countdownWords(one("2026-12-20"), at("2026-12-23T12:00:00Z"))).toBe("3 days ago");
  });
  it("counts whole months, and the month's end when a month is shorter", () => {
    const months = (date: string, iso: string) => countdownWords(one(date, { format: "months" }), at(iso));
    expect(months("2027-02-26", "2026-12-23T12:00:00Z")).toBe("2 months, 3 days");
    expect(months("2027-02-28", "2027-01-31T12:00:00Z")).toBe("1 month");
    expect(months("2027-01-04", "2026-12-23T12:00:00Z")).toBe("12 days");
    expect(months("2028-02-29", "2027-02-28T12:00:00Z")).toBe("12 months, 1 day");
  });
  it("runs live over both changes of the clocks", () => {
    // Irish clocks go forward on 28 March 2027 and back on 31 October.
    expect(timeLeft(one("2027-03-29"), at("2027-03-27T12:00:00Z"))).toMatchObject({ days: 1, hours: 12, minutes: 0, seconds: 0 });
    expect(timeLeft(one("2027-03-28", { time: "12:00" }), at("2027-03-28T00:30:00Z"))).toMatchObject({ days: 0, hours: 10, minutes: 30 });
    expect(timeLeft(one("2027-10-31", { time: "12:00" }), at("2027-10-30T23:30:00Z"))).toMatchObject({ days: 0, hours: 12, minutes: 30 });
    expect(timeLeft(one("2027-11-01"), at("2027-10-30T22:59:59Z"))).toMatchObject({ days: 1, hours: 0, minutes: 0, seconds: 1 });
    expect(timeLeft(one("2026-12-24"), at("2026-12-23T23:59:58Z"))).toMatchObject({ days: 0, hours: 0, minutes: 0, seconds: 2 });
  });
});
