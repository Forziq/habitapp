// How long before a task is due its reminder comes, in minutes.

const HOUR = 60;
const DAY = 24 * HOUR;
/** 30 days. */
export const REMINDER_MAX = 30 * DAY;

export const REMINDER_UNITS = { minutes: 1, hours: HOUR, days: DAY } as const;
export type ReminderUnit = keyof typeof REMINDER_UNITS;

/** The largest unit it's a whole number of: 90 is minutes, 120 is hours. */
export function reminderUnit(minutes: number): ReminderUnit {
  if (minutes === 0 || minutes % HOUR !== 0) return "minutes";
  return minutes % DAY === 0 ? "days" : "hours";
}

/** "15 min", "2 hours" or "1 day". */
export function reminderLength(minutes: number): string {
  const unit = reminderUnit(minutes);
  if (unit === "minutes") return `${minutes} min`;
  const count = minutes / REMINDER_UNITS[unit];
  return `${count} ${unit.slice(0, -1)}${count === 1 ? "" : "s"}`;
}
