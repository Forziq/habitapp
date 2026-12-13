import { ALL_DAY_REMINDER_TIME } from "./notifications";
import { addDays, TIME_ZONE } from "./day";
import { VTIMEZONE, compactDate, duration, escapeText, serialise, utcStamp } from "./ical";

export type CalendarTask = {
  id: number;
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  completed: boolean;
  updatedAt: Date;
  /** Opens it in the app. */
  url: string;
};

function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function event(task: CalendarTask, host: string): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:task-${task.id}@${host}`,
    `DTSTAMP:${utcStamp(task.updatedAt)}`,
    `LAST-MODIFIED:${utcStamp(task.updatedAt)}`,
  ];
  if (task.dueTime) {
    lines.push(
      `DTSTART;TZID=${TIME_ZONE}:${compactDate(task.dueDate)}T${task.dueTime.replace(":", "")}00`,
      "DURATION:PT30M",
    );
  } else {
    lines.push(
      `DTSTART;VALUE=DATE:${compactDate(task.dueDate)}`,
      `DTEND;VALUE=DATE:${compactDate(addDays(task.dueDate, 1))}`,
    );
  }
  lines.push(`SUMMARY:${escapeText(task.completed ? `✓ ${task.title}` : task.title)}`);
  if (task.notes) lines.push(`DESCRIPTION:${escapeText(task.notes)}`);
  lines.push(`URL:${task.url}`, "TRANSP:TRANSPARENT");

  if (task.reminderOffsetMin !== null && !task.completed) {
    // All-day tasks are reminded relative to 09:00, like the push reminders.
    const startOffset = task.dueTime ? 0 : minutesOf(ALL_DAY_REMINDER_TIME);
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(task.title)}`,
      `TRIGGER:${duration(startOffset - task.reminderOffsetMin)}`,
      "END:VALARM",
    );
  }
  lines.push("END:VEVENT");
  return lines;
}

/** The tasks feed as an iCalendar document (CRLF line endings). */
export function buildTaskCalendar(tasks: CalendarTask[], host: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${host}//Habit//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Habit – Tasks",
    `X-WR-TIMEZONE:${TIME_ZONE}`,
    "X-PUBLISHED-TTL:PT15M",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    ...VTIMEZONE,
    ...tasks.flatMap((task) => event(task, host)),
    "END:VCALENDAR",
  ];
  return serialise(lines);
}
