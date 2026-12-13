import { TIME_ZONE } from "./day";
import { VTIMEZONE, compactDate, escapeText, serialise, utcStamp } from "./ical";

export type TodoTask = {
  id: number;
  title: string;
  notes: string;
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

// Apple's own low, medium and high. No priority is left out.
const PRIORITIES = [null, 9, 5, 1];

function dueLines(date: string, time: string | null): string[] {
  const value = time
    ? `;TZID=${TIME_ZONE}:${compactDate(date)}T${time.replace(":", "")}00`
    : `;VALUE=DATE:${compactDate(date)}`;
  return [`DTSTART${value}`, `DUE${value}`];
}

/** One task as an iCalendar document with a single to-do, the form CalDAV stores reminders in. */
export function buildTodo(task: TodoTask, host: string): string {
  const priority = PRIORITIES[task.priority];
  return serialise([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${host}//Habit//EN`,
    "CALSCALE:GREGORIAN",
    ...(task.dueTime ? VTIMEZONE : []),
    "BEGIN:VTODO",
    `UID:task-${task.id}@${host}`,
    `DTSTAMP:${utcStamp(task.updatedAt)}`,
    `CREATED:${utcStamp(task.createdAt)}`,
    `LAST-MODIFIED:${utcStamp(task.updatedAt)}`,
    `SUMMARY:${escapeText(task.title)}`,
    ...(task.notes ? [`DESCRIPTION:${escapeText(task.notes)}`] : []),
    ...(task.dueDate ? dueLines(task.dueDate, task.dueTime) : []),
    ...(priority ? [`PRIORITY:${priority}`] : []),
    ...(task.completedAt
      ? ["STATUS:COMPLETED", "PERCENT-COMPLETE:100", `COMPLETED:${utcStamp(task.completedAt)}`]
      : ["STATUS:NEEDS-ACTION"]),
    "END:VTODO",
    "END:VCALENDAR",
  ]);
}

/** Whether the to-do in an iCalendar document is ticked, or null if there isn't a to-do in it. */
export function readTodo(document: string): { completed: boolean } | null {
  const lines = document.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const start = lines.indexOf("BEGIN:VTODO");
  const end = lines.indexOf("END:VTODO", start);
  if (start === -1 || end === -1) return null;
  const todo = lines.slice(start, end);
  const status = todo.find((line) => line.startsWith("STATUS"))?.split(":")[1];
  return { completed: status ? status === "COMPLETED" : todo.some((line) => line.startsWith("COMPLETED")) };
}
