import { and, asc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moods } from "@/db/schema";
import { invalid } from "./errors";
import { currentDay } from "./settings";
import { calendarDate } from "./validation";

export const moodValue = z.number().int().min(1).max(5).describe("1 low, 2 meh, 3 okay, 4 good, 5 great.");

export type MoodDay = { date: string; value: number };

/** Sets a day's mood, or clears it with null. Future days are refused. */
export function setMood(date: string, value: number | null): MoodDay | null {
  if (!calendarDate.safeParse(date).success || date > currentDay()) throw invalid("You can't log that day.");
  const db = getDb();
  if (value === null) {
    db.delete(moods).where(eq(moods.date, date)).run();
    return null;
  }
  if (!moodValue.safeParse(value).success) throw invalid("A mood is 1 to 5.");
  db.insert(moods).values({ date, value }).onConflictDoUpdate({ target: moods.date, set: { value } }).run();
  return { date, value };
}

export function moodOn(date: string): number | null {
  return getDb().select({ value: moods.value }).from(moods).where(eq(moods.date, date)).get()?.value ?? null;
}

export function moodsBetween(from: string, to: string): MoodDay[] {
  return getDb().select().from(moods).where(and(gte(moods.date, from), lte(moods.date, to))).orderBy(asc(moods.date)).all();
}
