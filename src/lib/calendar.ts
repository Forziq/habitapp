import { addDays, TIME_ZONE } from "./day";
import { KIND_LABELS, type ClassKind } from "./classes";
import { VTIMEZONE, compactDate, duration, escapeText, serialise, utcStamp } from "./ical";

export type CalendarTask = {
  id: number;
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  updatedAt: Date;
  /** Opens it in the app. */
  url: string;
};

/** A class on one day. */
export type CalendarClass = {
  classId: number;
  moduleCode: string;
  title: string;
  kind: ClassKind;
  lecturer: string;
  room: string;
  plannedDate: string;
  date: string;
  start: string;
  end: string;
  week: number;
  updatedAt: Date;
  url: string;
};

/** A birthday or a countdown: a day, or a moment on it. */
export type CalendarDay = {
  /** Stays the same when the day is changed, so it moves instead of doubling. */
  uid: string;
  title: string;
  description: string;
  date: string;
  time: string | null;
  updatedAt: Date;
  url: string;
};

const localTime = (date: string, time: string) => `TZID=${TIME_ZONE}:${compactDate(date)}T${time.replace(":", "")}00`;

function classEvent(item: CalendarClass, host: string): string[] {
  const lines = [
    "BEGIN:VEVENT",
    // By the planned day, so a class that moves stays the same event.
    `UID:class-${item.classId}-${item.plannedDate}@${host}`,
    `DTSTAMP:${utcStamp(item.updatedAt)}`,
    `LAST-MODIFIED:${utcStamp(item.updatedAt)}`,
    `DTSTART;${localTime(item.date, item.start)}`,
    `DTEND;${localTime(item.date, item.end)}`,
    `SUMMARY:${escapeText([item.moduleCode, item.title].filter(Boolean).join(" "))}`,
    `DESCRIPTION:${escapeText([item.kind === "other" ? "Class" : KIND_LABELS[item.kind], item.lecturer, `week ${item.week}`].filter(Boolean).join(" · "))}`,
  ];
  if (item.room) lines.push(`LOCATION:${escapeText(item.room)}`);
  lines.push(`URL:${item.url}`, "END:VEVENT");
  return lines;
}

/** When something without an end is on: half an hour from its time, or the whole day. */
const span = (date: string, time: string | null): string[] => (time ? [`DTSTART;${localTime(date, time)}`, "DURATION:PT30M"] : [`DTSTART;VALUE=DATE:${compactDate(date)}`, `DTEND;VALUE=DATE:${compactDate(addDays(date, 1))}`]);

/** It never marks him as busy, and has no alert. */
function dayEvent({ uid, title, description, date, time, updatedAt, url }: CalendarDay, host: string): string[] {
  return [
    "BEGIN:VEVENT",
    `UID:${uid}@${host}`,
    `DTSTAMP:${utcStamp(updatedAt)}`,
    `LAST-MODIFIED:${utcStamp(updatedAt)}`,
    ...span(date, time),
    `SUMMARY:${escapeText(title)}`,
    ...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
    `URL:${url}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  ];
}

function minutesOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function taskEvent(task: CalendarTask, host: string, allDayTime: string): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:task-${task.id}@${host}`,
    `DTSTAMP:${utcStamp(task.updatedAt)}`,
    `LAST-MODIFIED:${utcStamp(task.updatedAt)}`,
  ];
  lines.push(...span(task.dueDate, task.dueTime));
  lines.push(`SUMMARY:${escapeText(task.title)}`);
  if (task.notes) lines.push(`DESCRIPTION:${escapeText(task.notes)}`);
  lines.push(`URL:${task.url}`, "TRANSP:TRANSPARENT");

  if (task.reminderOffsetMin !== null) {
    // All-day tasks are reminded relative to the time in Settings, like the push reminders.
    const startOffset = task.dueTime ? 0 : minutesOf(allDayTime);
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

/** The feed of open tasks, classes, birthdays and countdowns as an iCalendar document (CRLF line endings). Reminders of all-day tasks count from allDayTime. */
export function buildCalendar(tasks: CalendarTask[], classes: CalendarClass[], days: CalendarDay[], host: string, allDayTime: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${host}//Habit//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Habit",
    `X-WR-TIMEZONE:${TIME_ZONE}`,
    "X-PUBLISHED-TTL:PT15M",
    "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
    ...VTIMEZONE,
    ...tasks.flatMap((task) => taskEvent(task, host, allDayTime)),
    ...classes.flatMap((item) => classEvent(item, host)),
    ...days.flatMap((day) => dayEvent(day, host)),
    "END:VCALENDAR",
  ];
  return serialise(lines);
}
