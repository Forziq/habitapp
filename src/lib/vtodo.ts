import { TZDate } from "@date-fns/tz";
import { TIME_ZONE, dublinInstant, dublinParts, isValidDate } from "./day";
import { VTIMEZONE, compactDate, escapeText, serialise, utcStamp } from "./ical";

/** A reminder as an iCalendar to-do. */
export type Todo = {
  uid: string;
  title: string;
  notes: string;
  /** As in the app: 0 none, 1 low, 2 medium, 3 high. */
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Opens it in the app. */
  url: string;
};

// Apple's own low, medium and high. No priority is left out.
const PRIORITIES = [null, 9, 5, 1];

function dueLines(date: string, time: string | null): string[] {
  const value = time
    ? `;TZID=${TIME_ZONE}:${compactDate(date)}T${time.replace(":", "")}00`
    : `;VALUE=DATE:${compactDate(date)}`;
  return [`DTSTART${value}`, `DUE${value}`];
}

/** An iCalendar document with a single to-do, the form CalDAV stores reminders in. */
export function buildTodo(todo: Todo, host: string): string {
  const priority = PRIORITIES[todo.priority];
  return serialise([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${host}//Habit//EN`,
    "CALSCALE:GREGORIAN",
    ...(todo.dueTime ? VTIMEZONE : []),
    "BEGIN:VTODO",
    `UID:${todo.uid}`,
    `DTSTAMP:${utcStamp(todo.updatedAt)}`,
    `CREATED:${utcStamp(todo.createdAt)}`,
    `LAST-MODIFIED:${utcStamp(todo.updatedAt)}`,
    `SUMMARY:${escapeText(todo.title)}`,
    ...(todo.notes ? [`DESCRIPTION:${escapeText(todo.notes)}`] : []),
    `URL:${todo.url}`,
    ...(todo.dueDate ? dueLines(todo.dueDate, todo.dueTime) : []),
    ...(priority ? [`PRIORITY:${priority}`] : []),
    ...(todo.completedAt
      ? ["STATUS:COMPLETED", "PERCENT-COMPLETE:100", `COMPLETED:${utcStamp(todo.completedAt)}`]
      : ["STATUS:NEEDS-ACTION"]),
    "END:VTODO",
    "END:VCALENDAR",
  ]);
}

const CHECKLIST_HEADING = "Checklist:";
const CHECKLIST_BLOCK = /(?:\n\n|^)Checklist:(?:\n[☐☑] .*)+/;

/** A task's notes with its checklist written out underneath, because Reminders can't have the steps. */
export function withChecklist(notes: string, steps: { title: string; done: boolean }[]): string {
  if (steps.length === 0) return notes;
  const lines = steps.map((step) => `${step.done ? "☑" : "☐"} ${step.title.replace(/\s*\n\s*/g, " ")}`);
  return `${notes}${notes ? "\n\n" : ""}${[CHECKLIST_HEADING, ...lines].join("\n")}`;
}

/** The notes without the checklist that withChecklist put there. */
export function withoutChecklist(notes: string): string {
  return notes.replace(CHECKLIST_BLOCK, "");
}

export type ReadTodo = Pick<Todo, "title" | "notes" | "priority" | "dueDate" | "dueTime"> & {
  uid: string | null;
  completed: boolean;
  modifiedAt: Date | null;
  /** When its alert goes off, in minutes before the due time (09:00 for all-day ones). null without one. */
  alertMinutesBefore: number | null;
};

type Property = { name: string; params: Map<string, string>; value: string };

function readLine(line: string): Property | null {
  const match = /^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:]*)(?:,(?:"[^"]*"|[^";:]*))*)*):(.*)$/.exec(line);
  if (!match) return null;
  const params = new Map<string, string>();
  for (const [, key, value] of match[2].matchAll(/;([A-Za-z0-9-]+)=((?:"[^"]*"|[^";:])*)/g)) {
    params.set(key.toUpperCase(), value.replace(/"/g, ""));
  }
  return { name: match[1].toUpperCase(), params, value: match[3] };
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, char: string) => (char === "n" || char === "N" ? "\n" : char));
}

/** An instant, from a UTC time or a local time in the property's time zone (Dublin if it has none we know). */
function readInstant({ params, value }: Property): Date | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(value);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  if (match[7]) return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  for (const zone of [params.get("TZID"), TIME_ZONE]) {
    if (!zone) continue;
    const time = new TZDate(year, month - 1, day, hour, minute, second, zone).getTime();
    if (!Number.isNaN(time)) return new Date(time);
  }
  return null;
}

function readDue(property: Property | undefined): Pick<Todo, "dueDate" | "dueTime"> {
  const none = { dueDate: null, dueTime: null };
  if (!property) return none;
  const day = /^(\d{4})(\d{2})(\d{2})$/.exec(property.value);
  if (day) {
    const date = day.slice(1).join("-");
    return isValidDate(date) ? { dueDate: date, dueTime: null } : none;
  }
  const instant = readInstant(property);
  if (!instant) return none;
  const { date, hour, minute } = dublinParts(instant);
  return { dueDate: date, dueTime: [hour, minute].map((part) => String(part).padStart(2, "0")).join(":") };
}

/** iCalendar: 1 to 4 high, 5 medium, 6 to 9 low, 0 none. */
function readPriority(value: string | undefined): number {
  const given = Number(value ?? 0);
  if (!(given >= 1 && given <= 9)) return 0;
  return given < 5 ? 3 : given === 5 ? 2 : 1;
}

/** A duration such as -PT15M or P1D, in minutes. */
function readDuration(value: string): number | null {
  const match = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!match) return null;
  const [weeks, days, hours, minutes] = match.slice(2, 6).map((part) => Number(part ?? 0));
  return (match[1] === "-" ? -1 : 1) * (((weeks * 7 + days) * 24 + hours) * 60 + minutes);
}

function readAlert(alarm: Property[], { dueDate, dueTime }: Pick<Todo, "dueDate" | "dueTime">, allDayTime: string): number | null {
  // Alerts for a place, not a time, carry a trigger long in the past.
  if (!dueDate || alarm.some(({ name }) => name === "X-APPLE-PROXIMITY")) return null;
  const trigger = alarm.find(({ name }) => name === "TRIGGER");
  if (!trigger) return null;
  const due = dublinInstant(dueDate, dueTime ?? allDayTime).getTime();
  const start = dublinInstant(dueDate, dueTime ?? "00:00").getTime();
  const offset = readDuration(trigger.value);
  const at = offset === null ? readInstant(trigger)?.getTime() : start + offset * 60_000;
  if (at === undefined || new Date(at).getUTCFullYear() < 2000) return null;
  return Math.round((due - at) / 60_000);
}

/** The to-do in an iCalendar document, or null if there isn't one in it. allDayTime: when those without a time are reminded. */
export function readTodo(document: string, allDayTime: string): ReadTodo | null {
  const lines = document.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const start = lines.indexOf("BEGIN:VTODO");
  const end = lines.indexOf("END:VTODO", start);
  if (start === -1 || end === -1) return null;

  const own = new Map<string, Property>();
  const alarms: Property[][] = [];
  // Components inside the to-do, the innermost last.
  const open: string[] = [];
  for (const line of lines.slice(start + 1, end)) {
    const property = readLine(line);
    if (!property) continue;
    if (property.name === "BEGIN") {
      open.push(property.value);
      if (property.value === "VALARM") alarms.push([]);
    } else if (property.name === "END") open.pop();
    else if (open.length === 0) own.set(property.name, property);
    else if (open.at(-1) === "VALARM") alarms.at(-1)!.push(property);
  }

  const text = (name: string) => unescapeText(own.get(name)?.value ?? "");
  const due = readDue(own.get("DUE"));
  const status = own.get("STATUS")?.value.toUpperCase();
  const modified = own.get("LAST-MODIFIED") ?? own.get("DTSTAMP");
  return {
    uid: own.get("UID")?.value || null,
    title: text("SUMMARY"),
    notes: text("DESCRIPTION"),
    priority: readPriority(own.get("PRIORITY")?.value),
    ...due,
    completed: status ? status === "COMPLETED" : own.has("COMPLETED"),
    modifiedAt: modified ? readInstant(modified) : null,
    alertMinutesBefore: alarms.map((alarm) => readAlert(alarm, due, allDayTime)).find((minutes) => minutes !== null) ?? null,
  };
}
