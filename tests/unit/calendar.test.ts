import { describe, expect, it } from "vitest";
import { buildCalendar, type CalendarClass, type CalendarTask } from "@/lib/calendar";

const updatedAt = new Date("2026-12-01T10:00:00Z");
const base: CalendarTask = {
  id: 1,
  title: "Timed",
  notes: "",
  dueDate: "2026-12-11",
  dueTime: "15:00",
  reminderOffsetMin: 15,
  completed: false,
  url: "https://habit.example/tasks/1?task=1",
  updatedAt,
};

const tasks: CalendarTask[] = [
  base,
  { ...base, id: 2, title: "All day", dueTime: null, reminderOffsetMin: 0 },
  { ...base, id: 3, title: "Day before", dueTime: null, reminderOffsetMin: 1440 },
  { ...base, id: 4, title: "Finished", completed: true },
  { ...base, id: 5, title: "Notes", notes: "a, b; c\nd" },
  { ...base, id: 6, title: "A very long title ".repeat(10) + "é".repeat(30) },
];

const classes: CalendarClass[] = [
  {
    classId: 3,
    moduleCode: "CMPU2007",
    title: "Databases, part 2",
    kind: "lab",
    lecturer: "Aoife Byrne",
    room: "Room 4; East",
    plannedDate: "2026-12-15",
    date: "2026-12-16",
    start: "10:00",
    end: "12:00",
    week: 13,
    url: "https://habit.example/classes?week=2026-12-16",
    updatedAt,
  },
  { classId: 4, moduleCode: "", title: "Study group", kind: "other", lecturer: "", room: "", plannedDate: "2026-12-17", date: "2026-12-17", start: "09:00", end: "10:00", week: 13, url: "https://habit.example/classes?week=2026-12-17", updatedAt },
];

const ics = buildCalendar(tasks, classes, "habit.example.com");

describe("buildCalendar", () => {
  it("matches the snapshot", () => {
    expect(ics).toMatchSnapshot();
  });

  it("uses CRLF and keeps lines within 75 bytes", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("includes calendar metadata and stable UIDs", () => {
    expect(ics).toContain("X-WR-CALNAME:Habit\r\n");
    expect(ics).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT15M");
    expect(ics).toContain("UID:task-1@habit.example.com");
  });

  it("sets alarm triggers", () => {
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics).toContain("TRIGGER:PT9H");
    expect(ics).toContain("TRIGGER:-PT15H");
  });

  it("marks completed tasks and drops their alarm", () => {
    const done = buildCalendar([{ ...base, completed: true }], [], "habit.example.com");
    expect(done).toContain("SUMMARY:✓ Timed");
    expect(done).not.toContain("VALARM");
  });

  it("has one event per class, named after its planned day, with no alarm", () => {
    expect(ics).toContain("UID:class-3-2026-12-15@habit.example.com");
    expect(ics).toContain("DTSTART;TZID=Europe/Dublin:20261216T100000\r\nDTEND;TZID=Europe/Dublin:20261216T120000");
    expect(ics).toContain("SUMMARY:CMPU2007 Databases\\, part 2");
    expect(ics).toContain("LOCATION:Room 4\\; East");
    expect(ics).toContain("SUMMARY:Study group");
  });

  it("escapes notes and folds long titles", () => {
    expect(ics).toContain("DESCRIPTION:a\\, b\\; c\\nd");
    expect(ics).toMatch(/\r\n [^\r]/);
  });
});
