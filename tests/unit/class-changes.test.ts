import { describe, expect, it } from "vitest";
import { describeDifference, findDifferences, formatDates, seenOf, type Difference } from "@/lib/class-changes";
import type { AppClass, LinkClass } from "@/lib/class-link";

const WEEKS = ["2027-01-25", "2027-02-01", "2027-02-08", "2027-02-15"];
const link = (change: Partial<LinkClass> = {}): LinkClass => ({ moduleCode: "CMPU2007", title: "Databases", kind: "lecture", lecturer: "Aoife Byrne", weekday: "monday", start: "09:00", end: "11:00", room: "A-101", weeks: WEEKS, oneOffs: {}, uids: [], ...change });
const at = { date: "2027-01-24", time: "12:00" };
const usual = { newDate: null, newStart: null, newEnd: null, newRoom: null };

/** The changes of a class the user never touched, in words. */
function words(before: LinkClass, after: LinkClass, app: AppClass[] = after.weeks.length > 0 ? [after] : []) {
  return findDifferences(seenOf(before), after, app, at).map((found: Difference) => {
    const { date, scope, current, next } = describeDifference(found, at.date);
    const side = (lines: typeof current) => lines.map(({ label, text }) => `${label}: ${text}`);
    return { date, scope, current: side(current), next: side(next) };
  });
}

describe("formatDates", () => {
  it.each([
    [["2027-01-25"], "25 Jan"],
    [["2027-01-25", "2027-02-01", "2027-02-15"], "25 Jan, 1 Feb and 15 Feb"],
    [WEEKS, "25 Jan to 15 Feb (4 weeks)"],
    [["2027-01-25", "2027-02-08", "2027-02-15", "2027-02-22"], "25 Jan, 8 Feb and 2 more"],
  ])("writes %j", (dates, text) => expect(formatDates(dates)).toBe(text));
});

describe("changes in words", () => {
  it("are none when nothing differs", () => expect(words(link(), link())).toEqual([]));

  it("name what differs for the whole class, with an empty value in words", () => {
    expect(words(link({ room: "" }), link({ weekday: "friday" }))).toEqual([
      { date: "2027-01-25", scope: "From Mon 25 Jan on", current: ["Time: Mondays 09:00–11:00", "Room: No room"], next: ["Time: Fridays 09:00–11:00", "Room: A-101"] },
    ]);
    expect(words(link(), link({ title: "Databases 2", moduleCode: "", kind: "lab" }))).toEqual([
      { date: "2027-01-25", scope: "", current: ["Title: Databases", "Module: CMPU2007", "Type: Lecture"], next: ["Title: Databases 2", "Module: None", "Type: Lab"] },
    ]);
  });

  it("put weeks that changed alike together, and say which", () => {
    const rooms = Object.fromEntries([WEEKS[0], WEEKS[2]].map((week) => [week, { ...usual, newRoom: "B-1" }]));
    expect(words(link(), link({ oneOffs: { ...rooms, [WEEKS[1]]: { ...usual, newStart: "10:00" } } }))).toEqual([
      { date: "2027-01-25", scope: "On 25 Jan and 8 Feb", current: ["Room: A-101"], next: ["Room: B-1"] },
      { date: "2027-02-01", scope: "Only Mon 1 Feb", current: ["Time: Mon 1 Feb, 09:00–11:00"], next: ["Time: Mon 1 Feb, 10:00–11:00"] },
    ]);
  });

  it("say which days come and go", () => {
    expect(words(link({ weeks: WEEKS.slice(0, 3) }), link({ weeks: WEEKS.slice(1) }))).toEqual([
      { date: "2027-01-25", scope: "", current: ["Class on: 25 Jan"], next: ["No class on: 25 Jan"] },
      { date: "2027-02-15", scope: "", current: ["No class on: 15 Feb"], next: ["Class on: 15 Feb"] },
    ]);
  });

  it("show the whole class when one side doesn't have it", () => {
    const whole = ["Time: Mondays 09:00–11:00", "Room: A-101", "Dates: 25 Jan to 15 Feb (4 weeks)"];
    expect(words(link({ weeks: [] }), link())).toEqual([{ date: "2027-01-25", scope: "", current: [": Not in your timetable"], next: whole }]);
    expect(words(link(), link({ weeks: [] }))).toEqual([{ date: "2027-01-25", scope: "", current: whole, next: [": Removed"] }]);
    expect(words(link(), link({ room: "B-1" }), [])).toEqual([]);
  });
});
