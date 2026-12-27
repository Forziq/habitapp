import { z } from "zod";
import { isValidDate } from "@/lib/day";

export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.");
export const calendarDate = z.string().refine(isValidDate, "Not a valid date.").describe("YYYY-MM-DD");
export const id = z.number().int().positive();
/** A rating in half stars. */
export const stars = z.number().min(0.5).max(5).multipleOf(0.5, "Ratings go up in halves.");
export const idList = z.array(id).max(1000);

/** Task reminder choices in minutes before the due time: at time, 15 min, 1 h, 1 day. */
export const REMINDER_OFFSETS = [0, 15, 60, 1440] as const;

/** Drops keys set to undefined, so they can't overwrite a value when spread. */
export function defined<T extends object>(values: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}
