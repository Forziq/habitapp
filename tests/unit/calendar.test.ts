import { describe, expect, it } from "vitest";
import { buildTaskCalendar, type CalendarTask } from "@/lib/calendar";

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

const ics = buildTaskCalendar(tasks, "habit.example.com");

describe("buildTaskCalendar", () => {
  it("matches the snapshot", () => {
    expect(ics).toMatchSnapshot();
  });

  it("uses CRLF and keeps lines within 75 bytes", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("includes calendar metadata and stable UIDs", () => {
    expect(ics).toContain("X-WR-CALNAME:Habit – Tasks");
    expect(ics).toContain("REFRESH-INTERVAL;VALUE=DURATION:PT15M");
    expect(ics).toContain("UID:task-1@habit.example.com");
  });

  it("sets alarm triggers", () => {
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics).toContain("TRIGGER:PT9H");
    expect(ics).toContain("TRIGGER:-PT15H");
  });

  it("marks completed tasks and drops their alarm", () => {
    const done = buildTaskCalendar([{ ...base, completed: true }], "habit.example.com");
    expect(done).toContain("SUMMARY:✓ Timed");
    expect(done).not.toContain("VALARM");
  });

  it("escapes notes and folds long titles", () => {
    expect(ics).toContain("DESCRIPTION:a\\, b\\; c\\nd");
    expect(ics).toMatch(/\r\n [^\r]/);
  });
});
