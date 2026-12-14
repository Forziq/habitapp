import { describe, expect, it } from "vitest";
import { parseTimetable } from "@/lib/timetable";

const rows = (text: string) => {
  const parsed = parseTimetable(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.rows;
};
const error = (text: string) => (parseTimetable(text) as { error: string }).error;

describe("parseTimetable", () => {
  it("reads CSV with the spellings people use", () => {
    expect(
      rows(
        '﻿Module code,Title,Type,Room,Day,Start,End,Valid from,Valid until,Weeks,Excluded dates\r\n' +
          'CMPU2007,"Databases, part ""2""",Lab,KE-1-008,Mon,9:00,11:00,2026-09-14,2026-12-11,"1-6, 8",2026-10-26 2026-10-27\r\n' +
          ",Study,,,THURSDAY,14:00,15:00,,,odd,\r\n\r\n",
      ),
    ).toEqual([
      {
        moduleCode: "CMPU2007",
        title: 'Databases, part "2"',
        kind: "lab",
        room: "KE-1-008",
        weekday: "monday",
        start: "09:00",
        end: "11:00",
        validFrom: "2026-09-14",
        validUntil: "2026-12-11",
        weeks: [1, 2, 3, 4, 5, 6, 8],
        excludedDates: ["2026-10-26", "2026-10-27"],
      },
      { title: "Study", weekday: "thursday", start: "14:00", end: "15:00", weekRule: "odd" },
    ]);
  });

  it("reads tabs, as copied from a spreadsheet, and semicolons", () => {
    const expected = [{ title: "Maths", weekday: "friday", start: "09:00", end: "10:00" }];
    expect(rows("title\tday\tstart\tend\nMaths\tFri\t09:00\t10:00")).toEqual(expected);
    expect(rows("title;day;start;end\nMaths;Fri;09:00;10:00")).toEqual(expected);
  });

  it("reads JSON, with dates shared by every class unless it has its own", () => {
    const one = { title: "Maths", weekday: "Wed", start: "09:00", end: "10:00" };
    expect(rows(JSON.stringify({ validFrom: "2026-09-14", validUntil: "2026-12-11", classes: [one, { ...one, validUntil: "2026-10-30", weeks: "2-3" }] }))).toEqual([
      { ...one, weekday: "wednesday", validFrom: "2026-09-14", validUntil: "2026-12-11" },
      { ...one, weekday: "wednesday", validFrom: "2026-09-14", validUntil: "2026-10-30", weeks: [2, 3] },
    ]);
    expect(rows(JSON.stringify([one]))).toHaveLength(1);
  });

  it("passes on what it can't read, for the check that follows", () => {
    expect(rows("title,day,start,end,weeks\nMaths,Someday,9am,10:00,now and then")).toEqual([{ title: "Maths", weekday: "Someday", start: "9am", end: "10:00", weeks: "now and then" }]);
  });

  it("says what's wrong", () => {
    expect(error("  ")).toContain("Paste");
    expect(error("{nope")).toContain("valid JSON");
    expect(error("{}")).toContain("No classes");
    expect(error("[1]")).toContain("object");
    expect(error("title,day,start\nMaths,Mon,09:00")).toBe("There's no end column.");
    expect(error("title,day,start,end,teacher\n")).toContain("Unknown column “teacher”");
    expect(error("title,day,start,end")).toContain("no classes");
    expect(error('title,day,start,end\n"Maths,Mon,09:00,10:00')).toContain("never closed");
  });
});
