import { WEEKDAYS, parseWeeks } from "./classes";

// Reads a timetable pasted or uploaded as JSON or CSV (the format is in the README). This only
// turns text into rows; the classes service checks what's in them.

/** The columns of a CSV file and the fields they fill. */
const COLUMNS: Record<string, string> = {
  module_code: "moduleCode",
  module: "moduleCode",
  code: "moduleCode",
  title: "title",
  kind: "kind",
  type: "kind",
  room: "room",
  lecturer: "lecturer",
  staff: "lecturer",
  weekday: "weekday",
  day: "weekday",
  start: "start",
  end: "end",
  valid_from: "validFrom",
  valid_until: "validUntil",
  week_one: "weekOne",
  weeks: "weeks",
  excluded_dates: "excludedDates",
  colour: "colour",
};
const REQUIRED = ["title", "weekday", "start", "end"];

/** What applies to every class that doesn't say otherwise. */
const SHARED = ["validFrom", "validUntil", "weekOne", "excludedDates"];

export type TimetableRow = Record<string, unknown>;
export type ParsedTimetable = { rows: TimetableRow[] } | { error: string };

/** Splits CSV into records. Quoted fields may hold commas, quotes ("") and line breaks. */
function parseCsv(text: string): string[][] | null {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const separator = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const records: string[][] = [[]];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (char === '"' && field.trim() === "") {
      quoted = true;
      field = "";
    } else if (char === separator || char === "\n") {
      records.at(-1)!.push(field.trim());
      field = "";
      if (char === "\n") records.push([]);
    } else {
      field += char;
    }
  }
  if (quoted) return null;
  records.at(-1)!.push(field.trim());
  return records.filter((record) => record.some((value) => value !== ""));
}

/** "Mon" or "MONDAY" as "monday". Anything else stays as it is, for the check that follows. */
function weekday(value: string): string {
  const name = value.trim().toLowerCase();
  return name.length >= 3 ? (WEEKDAYS.find((day) => day.startsWith(name)) ?? value) : value;
}

/** "9:00" as "09:00". */
const time = (value: string) => value.trim().replace(/^(\d:)/, "0$1");

/** People write days, times and weeks in more than one way. */
function tidy(row: TimetableRow): TimetableRow {
  const { weeks, ...rest } = row;
  const result: TimetableRow = { ...rest };
  if (typeof rest.weekday === "string") result.weekday = weekday(rest.weekday);
  if (typeof rest.kind === "string") result.kind = rest.kind.trim().toLowerCase();
  if (typeof rest.colour === "string") result.colour = rest.colour.trim().toLowerCase();
  for (const key of ["start", "end"]) if (typeof rest[key] === "string") result[key] = time(rest[key]);
  if (typeof weeks === "string") {
    const text = weeks.trim().toLowerCase();
    if (text === "all" || text === "odd" || text === "even") result.weekRule = text;
    // Text that isn't a list of weeks goes through as it is, so the check reports it.
    else if (text !== "") result.weeks = parseWeeks(text) ?? weeks;
  } else if (weeks !== undefined) {
    result.weeks = weeks;
  }
  return result;
}

function fromJson(text: string): ParsedTimetable {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "That isn't valid JSON. Check for a missing comma or bracket." };
  }
  const shared: TimetableRow = {};
  let classes: unknown = data;
  if (typeof data === "object" && data !== null && !Array.isArray(data)) {
    const given = data as TimetableRow;
    classes = given.classes;
    for (const key of SHARED) if (given[key] !== undefined) shared[key] = given[key];
  }
  if (!Array.isArray(classes) || classes.length === 0) return { error: "No classes found. JSON needs a list called classes." };
  if (classes.some((row) => typeof row !== "object" || row === null || Array.isArray(row))) return { error: "Each class has to be an object, like {\"title\": \"Databases\"}." };
  return { rows: classes.map((row) => tidy({ ...shared, ...row })) };
}

function fromCsv(text: string): ParsedTimetable {
  const records = parseCsv(text);
  if (!records) return { error: "A quote is opened but never closed." };
  const [header, ...lines] = records;
  const fields = header.map((name) => COLUMNS[name.toLowerCase().replace(/[\s-]+/g, "_")]);
  const unknown = header.find((name, i) => fields[i] === undefined && name !== "");
  if (unknown !== undefined) return { error: `Unknown column “${unknown.slice(0, 40)}”. The first line has to name the columns.` };
  const missing = REQUIRED.find((field) => !fields.includes(field));
  if (missing) return { error: `There's no ${missing} column.` };
  if (lines.length === 0) return { error: "There are no classes under the column names." };
  return {
    rows: lines.map((values) => {
      const row: TimetableRow = {};
      fields.forEach((field, i) => {
        const value = values[i] ?? "";
        if (field === undefined || value === "") return;
        row[field] = field === "excludedDates" ? value.split(/[;,\s]+/).filter(Boolean) : value;
      });
      return tidy(row);
    }),
  };
}

export function parseTimetable(text: string): ParsedTimetable {
  const trimmed = text.replace(/^﻿/, "").trim();
  if (trimmed === "") return { error: "Paste your timetable or choose a file." };
  return /^[[{]/.test(trimmed) ? fromJson(trimmed) : fromCsv(trimmed);
}
