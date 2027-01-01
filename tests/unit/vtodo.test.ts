import { describe, expect, it } from "vitest";
import { buildTodo, readTodo, withChecklist, withoutChecklist, type Todo } from "@/lib/vtodo";

const todo: Todo = {
  uid: "task-7@habit.example",
  title: "Essay; draft, part 1",
  notes: "Line one\nLine two \\ and a half",
  priority: 3,
  dueDate: "2026-12-18",
  dueTime: "15:00",
  completedAt: null,
  createdAt: new Date("2026-12-01T09:00:00Z"),
  updatedAt: new Date("2026-12-02T10:30:00Z"),
  url: "https://habit.example/tasks/1?task=7",
};
const build = (changes: Partial<Todo> = {}) => buildTodo({ ...todo, ...changes }, "habit.example");

describe("buildTodo", () => {
  it("writes a timed task in Dublin time", () => {
    const lines = build().split("\r\n");
    for (const line of [
      "BEGIN:VTIMEZONE",
      "UID:task-7@habit.example",
      "SUMMARY:Essay\\; draft\\, part 1",
      "URL:https://habit.example/tasks/1?task=7",
      "DUE;TZID=Europe/Dublin:20261218T150000",
      "PRIORITY:1",
      "STATUS:NEEDS-ACTION",
    ]) {
      expect(lines).toContain(line);
    }
  });

  it("writes an all-day task without a time zone, and leaves out what isn't set", () => {
    const document = build({ dueTime: null, priority: 0, notes: "" });
    expect(document).toContain("\r\nDUE;VALUE=DATE:20261218\r\n");
    expect(document).not.toMatch(/VTIMEZONE|PRIORITY|DESCRIPTION/);
    expect(build({ dueDate: null, dueTime: null })).not.toMatch(/DUE|DTSTART/);
  });

  it("is read back as it was written", () => {
    const { uid, title, notes, priority, dueDate, dueTime } = todo;
    expect(readTodo(build(), "09:00")).toEqual({
      uid, title, notes, priority, dueDate, dueTime, completed: false, modifiedAt: todo.updatedAt, alertMinutesBefore: null,
    });
    expect(readTodo(build({ completedAt: new Date("2026-12-03T08:00:00Z") }), "09:00")?.completed).toBe(true);
    const long = "Ünïcode and emoji 🎒 ".repeat(20).trim();
    expect(readTodo(build({ title: long }), "09:00")?.title).toBe(long);
  });
});

describe("readTodo", () => {
  const at = (allDayTime: string) => (...lines: string[]) =>
    readTodo(["BEGIN:VCALENDAR", "BEGIN:VTODO", ...lines, "END:VTODO", "END:VCALENDAR"].join("\r\n"), allDayTime);
  const read = at("09:00");
  const due = (line: string) => {
    const found = read(line);
    return [found?.dueDate, found?.dueTime];
  };

  it("reads whether it's ticked", () => {
    expect(read("STATUS:COMPLETED")?.completed).toBe(true);
    expect(read("COMPLETED:20261203T080000Z")?.completed).toBe(true);
    expect(read("STATUS:NEEDS-ACTION")?.completed).toBe(false);
    expect(read("SUMMARY:Plain")?.completed).toBe(false);
    expect(read("DESCRIPTION:see", " STATUS:COMPLETED", "STATUS:NEEDS-ACTION")?.completed).toBe(false);
  });

  it("turns any due date into Dublin time", () => {
    expect(due("DUE;VALUE=DATE:20261218")).toEqual(["2026-12-18", null]);
    expect(due("DUE:20260718T140000Z")).toEqual(["2026-07-18", "15:00"]);
    expect(due("DUE;TZID=America/New_York:20261218T200000")).toEqual(["2026-12-19", "01:00"]);
    expect(due("DUE:20261218T090000")).toEqual(["2026-12-18", "09:00"]);
    expect(due("DUE;TZID=Nowhere/Special:20261218T090000")).toEqual(["2026-12-18", "09:00"]);
    expect(due("DUE:soon")).toEqual([null, null]);
    expect(due("SUMMARY:Plain")).toEqual([null, null]);
  });

  it("maps every iCalendar priority", () => {
    const priorities = [0, 1, 4, 5, 6, 9].map((value) => read(`PRIORITY:${value}`)?.priority);
    expect(priorities).toEqual([0, 3, 3, 2, 1, 1]);
  });

  it("finds the alert, and keeps the alarm's own text out of the task", () => {
    const alarm = (...lines: string[]) => ["BEGIN:VALARM", "DESCRIPTION:Reminder", ...lines, "END:VALARM"];
    const timed = read("SUMMARY:A", "DUE;TZID=Europe/Dublin:20261218T150000", ...alarm("TRIGGER;VALUE=DATE-TIME:20261218T144500Z"));
    expect(timed).toMatchObject({ alertMinutesBefore: 15, notes: "" });
    expect(read("DUE;TZID=Europe/Dublin:20261218T150000", ...alarm("TRIGGER:-PT1H"))?.alertMinutesBefore).toBe(60);
    expect(read("DUE;VALUE=DATE:20261218", ...alarm("TRIGGER:PT9H"))?.alertMinutesBefore).toBe(0);
    expect(at("19:30")("DUE;VALUE=DATE:20261218", ...alarm("TRIGGER:PT9H"))?.alertMinutesBefore).toBe(630);
    const place = alarm("X-APPLE-PROXIMITY:ARRIVE", "TRIGGER;VALUE=DATE-TIME:19760401T005545Z");
    expect(read("DUE;VALUE=DATE:20261218", ...place)?.alertMinutesBefore).toBeNull();
  });

  it("only takes to-dos", () => {
    expect(readTodo("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VEVENT\r\nEND:VCALENDAR", "09:00")).toBeNull();
    expect(readTodo("", "09:00")).toBeNull();
  });
});

describe("the checklist in the notes", () => {
  const steps = [{ title: "Sources", done: true }, { title: "Intro", done: false }];

  it("is written under the notes and taken off again", () => {
    expect(withChecklist("Read ch. 3", steps)).toBe("Read ch. 3\n\nChecklist:\n☑ Sources\n☐ Intro");
    for (const notes of ["", "Read ch. 3", "Two\n\nparts"]) expect(withoutChecklist(withChecklist(notes, steps))).toBe(notes);
    expect(withChecklist("Read ch. 3", [])).toBe("Read ch. 3");
  });

  it("keeps what was written below it", () => {
    expect(withoutChecklist(`${withChecklist("Read", steps)}\nMore`)).toBe("Read\nMore");
  });
});
