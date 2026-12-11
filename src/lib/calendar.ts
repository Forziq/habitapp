import { ALL_DAY_REMINDER_TIME } from "./notifications";
import { addDays, TIME_ZONE } from "./day";

export type CalendarTask = {
  id: number;
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  completed: boolean;
  updatedAt: Date;
};

// Europe/Dublin: GMT in winter, IST (+01:00) from the last Sunday of March to the last Sunday of October.
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${TIME_ZONE}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0000",
  "TZOFFSETTO:+0100",
  "TZNAME:IST",
  "DTSTART:19700329T010000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0000",
  "TZNAME:GMT",
  "DTSTART:19701025T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line to at most 75 octets per line without splitting a character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (size + bytes > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const compactDate = (date: string) => date.replaceAll("-", "");

function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** Signed RFC 5545 duration, e.g. -PT15M, PT9H, -P1D. */
function duration(minutes: number): string {
  const sign = minutes < 0 ? "-" : "";
  const abs = Math.abs(minutes);
  if (abs === 0) return "PT0M";
  if (abs % 1440 === 0) return `${sign}P${abs / 1440}D`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}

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
  lines.push("TRANSP:TRANSPARENT");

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
  return lines.map(fold).join("\r\n") + "\r\n";
}
