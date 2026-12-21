// Which fields of a trade or plan Claude read from a screenshot, and which of those Egor took out again.
// Claude may only fill a field that is empty and that Egor hasn't emptied: see fillable().

/** screenshot: Claude filled it. cleared: Egor removed what Claude filled, so it isn't filled again. */
export type FieldMarks = Record<string, "screenshot" | "cleared">;

type Values = Record<string, string | number | null>;

/** The marks after Egor saves: a field he changed loses "From screenshot", one he saved as it was keeps it. */
export function marksAfterEdit(marks: FieldMarks, before: Values, after: Values): FieldMarks {
  const next: FieldMarks = {};
  for (const [field, mark] of Object.entries(marks)) {
    if (before[field] === after[field]) next[field] = mark;
    else if (after[field] === null) next[field] = "cleared";
  }
  return next;
}

export function fillable(field: string, current: Values, marks: FieldMarks): boolean {
  return current[field] === null && marks[field] !== "cleared";
}

export function markFilled(marks: FieldMarks, fields: string[]): FieldMarks {
  return { ...marks, ...Object.fromEntries(fields.map((field) => [field, "screenshot" as const])) };
}

export function fromScreenshot(marks: FieldMarks): string[] {
  return Object.keys(marks).filter((field) => marks[field] === "screenshot");
}
