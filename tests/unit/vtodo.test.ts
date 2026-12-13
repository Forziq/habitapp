import { describe, expect, it } from "vitest";
import { buildTodo, readTodo, type TodoTask } from "@/lib/vtodo";

const task: TodoTask = {
  id: 7,
  title: "Essay; draft, part 1",
  notes: "Line one\nLine two",
  priority: 3,
  dueDate: "2026-12-18",
  dueTime: "15:00",
  completedAt: null,
  createdAt: new Date("2026-12-01T09:00:00Z"),
  updatedAt: new Date("2026-12-02T10:30:00Z"),
};

describe("buildTodo", () => {
  it("writes a timed task in Dublin time", () => {
    const lines = buildTodo(task, "habit.example").split("\r\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "BEGIN:VTIMEZONE",
        "UID:task-7@habit.example",
        "SUMMARY:Essay\\; draft\\, part 1",
        "DESCRIPTION:Line one\\nLine two",
        "DUE;TZID=Europe/Dublin:20261218T150000",
        "PRIORITY:1",
        "STATUS:NEEDS-ACTION",
      ]),
    );
  });

  it("writes an all-day task without a time zone", () => {
    const document = buildTodo({ ...task, dueTime: null, priority: 0, notes: "" }, "habit.example");
    expect(document).toContain("\r\nDUE;VALUE=DATE:20261218\r\n");
    expect(document).not.toMatch(/VTIMEZONE|PRIORITY|DESCRIPTION/);
  });

  it("leaves the due date out when there is none", () => {
    expect(buildTodo({ ...task, dueDate: null, dueTime: null }, "habit.example")).not.toMatch(/DUE|DTSTART/);
  });

  it("marks a done task as completed", () => {
    const document = buildTodo({ ...task, completedAt: new Date("2026-12-03T08:00:00Z") }, "habit.example");
    expect(document).toContain("STATUS:COMPLETED\r\nPERCENT-COMPLETE:100\r\nCOMPLETED:20261203T080000Z");
    expect(readTodo(document)).toEqual({ completed: true });
  });
});

describe("readTodo", () => {
  const todo = (...lines: string[]) => ["BEGIN:VCALENDAR", "BEGIN:VTODO", ...lines, "END:VTODO", "END:VCALENDAR"].join("\r\n");

  it("reads whether it's ticked", () => {
    expect(readTodo(todo("STATUS:COMPLETED"))).toEqual({ completed: true });
    expect(readTodo(todo("COMPLETED:20261203T080000Z"))).toEqual({ completed: true });
    expect(readTodo(todo("STATUS:NEEDS-ACTION"))).toEqual({ completed: false });
    expect(readTodo(todo("SUMMARY:Plain"))).toEqual({ completed: false });
  });

  it("isn't fooled by text that looks like a status", () => {
    expect(readTodo(todo("DESCRIPTION:see", " STATUS:COMPLETED", "STATUS:NEEDS-ACTION"))).toEqual({ completed: false });
  });

  it("only takes to-dos", () => {
    expect(readTodo("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VEVENT\r\nEND:VCALENDAR")).toBeNull();
    expect(readTodo("")).toBeNull();
  });
});
