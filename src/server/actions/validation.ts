import { z } from "zod";
import { isValidDate } from "@/lib/day";

export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.");
export const calendarDate = z.string().refine(isValidDate, "Not a valid date.");
export const id = z.number().int().positive();
export const idList = z.array(id).max(1000);

/** Task reminder choices in minutes before the due time: at time, 15 min, 1 h, 1 day. */
export const REMINDER_OFFSETS = [0, 15, 60, 1440] as const;
