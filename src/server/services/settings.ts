import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { settings, type Settings } from "@/db/schema";
import { dayFor } from "@/lib/day";
import { parseInput } from "./errors";
import { timeOfDay } from "./validation";

const DEFAULT_DAY_END_HOUR = 4;

const settingsInput = z
  .object({
    dayEndHour: z.number().int().min(0).max(6),
    morningTime: timeOfDay,
    morningOn: z.boolean(),
    eveningTime: timeOfDay,
    eveningOn: z.boolean(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #007aff."),
  })
  .partial();

export type SettingsInput = z.input<typeof settingsInput>;

/** Settings for the user, creating the default row if needed. */
export function settingsFor(userId: number): Settings {
  const db = getDb();
  const row = db.select().from(settings).where(eq(settings.userId, userId)).get();
  if (row) return row;
  return db.insert(settings).values({ userId }).returning().get();
}

export function updateSettings(userId: number, input: SettingsInput): void {
  const values = parseInput(settingsInput, input);
  settingsFor(userId);
  if (Object.keys(values).length === 0) return;
  getDb().update(settings).set(values).where(eq(settings.userId, userId)).run();
}

/** The app's "today". Single user: the one settings row decides when the day ends. */
export function currentDay(now = new Date()): string {
  const row = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get();
  return dayFor(now, row?.dayEndHour ?? DEFAULT_DAY_END_HOUR);
}
