import { addDays, weekdayIndex } from "./day";
import { scheduleLabel } from "./habits";

/** How a task repeats. Always counted from its due date, never from when it was completed. */
export type Recurrence =
  | { type: "daily" }
  /** Bit 0 = Monday … bit 6 = Sunday. */
  | { type: "weekdays"; weekdays: number }
  /** The day of the month. Shorter months use their last day. */
  | { type: "monthly"; day: number }
  | { type: "interval"; days: number };

export const MAX_INTERVAL_DAYS = 365;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The given day in date's month, or `later` months on, clamped to the month's end. */
function dayOfMonth(date: string, day: number, later = 0): string {
  const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + later;
  const year = Math.floor(months / 12);
  const month = (months % 12) + 1;
  const clamped = Math.min(day, daysInMonth(year, month));
  return `${year}-${String(month).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

/** The first date after `date` that the rule falls on. */
export function nextDate(rule: Recurrence, date: string): string {
  switch (rule.type) {
    case "daily":
      return addDays(date, 1);
    case "interval":
      return addDays(date, rule.days);
    case "weekdays": {
      let next = addDays(date, 1);
      while ((rule.weekdays & (1 << weekdayIndex(next))) === 0) next = addDays(next, 1);
      return next;
    }
    case "monthly": {
      const thisMonth = dayOfMonth(date, rule.day);
      return thisMonth > date ? thisMonth : dayOfMonth(date, rule.day, 1);
    }
  }
}

/** The occurrence that follows `date`, leaving out the ones missed before today. */
export function nextOccurrence(rule: Recurrence, date: string, today: string): string {
  let next = nextDate(rule, date);
  while (next < today) next = nextDate(rule, next);
  return next;
}

/** Where a new rule starts when no date is given: the first day it falls on, today included. */
export function firstOccurrence(rule: Recurrence, today: string): string {
  return rule.type === "daily" || rule.type === "interval" ? today : nextDate(rule, addDays(today, -1));
}

/**
 * The rule after its task moved to another date. "Every Monday" moved to a Wednesday becomes
 * "every Wednesday", and the 5th becomes the 6th. Rules with several days stay as they are.
 */
export function followDate(rule: Recurrence, from: string | null, to: string): Recurrence {
  if (from === null || from === to) return rule;
  if (rule.type === "weekdays" && rule.weekdays === 1 << weekdayIndex(from)) return { ...rule, weekdays: 1 << weekdayIndex(to) };
  if (rule.type === "monthly" && dayOfMonth(from, rule.day) === from) return { ...rule, day: Number(to.slice(8)) };
  return rule;
}

export function sameRule(a: Recurrence | null, b: Recurrence | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.type === "weekdays") return b.type === "weekdays" && a.weekdays === b.weekdays;
  if (a.type === "monthly") return b.type === "monthly" && a.day === b.day;
  if (a.type === "interval") return b.type === "interval" && a.days === b.days;
  return b.type === "daily";
}

/** A half-filled form can hold a rule that never falls on a day. */
export function isComplete(rule: Recurrence): boolean {
  if (rule.type === "weekdays") return rule.weekdays > 0;
  if (rule.type === "monthly") return rule.day >= 1 && rule.day <= 31;
  return rule.type === "daily" || (rule.days >= 1 && rule.days <= MAX_INTERVAL_DAYS);
}

/** "15th" */
export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** "Every day", "Every Mon, Wed", "Monthly on the 31st" or "Every 2 weeks". */
export function recurrenceLabel(rule: Recurrence): string {
  switch (rule.type) {
    case "daily":
      return "Every day";
    case "weekdays": {
      const days = scheduleLabel({ schedule: "weekdays", weekdays: rule.weekdays });
      return days === "Every day" ? days : `Every ${days}`;
    }
    case "monthly":
      return `Monthly on the ${ordinal(rule.day)}`;
    case "interval": {
      if (rule.days === 1) return "Every day";
      const weeks = rule.days / 7;
      if (!Number.isInteger(weeks)) return `Every ${rule.days} days`;
      return weeks === 1 ? "Every week" : `Every ${weeks} weeks`;
    }
  }
}
