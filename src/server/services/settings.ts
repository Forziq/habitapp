import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { settings, users, type Settings } from "@/db/schema";
import { dayClock, dayFor, type DayClock } from "@/lib/day";
import { notFound, parseInput } from "./errors";
import { timeOfDay } from "./validation";

const DEFAULT_DAY_END_HOUR = 4;

export const settingsFields = z.object({
  dayEndHour: z.number().int().min(0).max(6).describe("Hour the day ends at, 0 to 6. Ticks before it count for the day before."),
  morningTime: timeOfDay,
  morningOn: z.boolean(),
  eveningTime: timeOfDay,
  eveningOn: z.boolean(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #08716b.").describe("Accent colour as #rrggbb."),
  theme: z.enum(["system", "light", "dark"]).describe("system follows the device."),
  darkStyle: z.enum(["graphite", "black"]).describe("How dark mode looks. black is a pure black page."),
  motion: z.enum(["full", "calm"]).describe("calm keeps counting and charts and drops the other animations."),
  weekStart: z.enum(["monday", "sunday"]),
  habitsInReminders: z.boolean().describe("Show today's check habits as a list called Habits today in Apple Reminders."),
  moodOn: z.boolean().describe("Ask for a mood, 1 to 5, each day on Today."),
  streakAlertOn: z.boolean().describe("Send one notification late in the day when a habit with a streak is still open."),
  streakAlertTime: timeOfDay.describe("When the streak notification is sent, HH:MM in Dublin time."),
});
export const settingsInput = settingsFields.partial();

export type AppSettings = z.output<typeof settingsFields>;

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

/** The user's choices, without anything secret such as the calendar token. */
export function publicSettings(row: Settings): AppSettings {
  return settingsFields.parse(row);
}

/** For the API, which has a token but no signed-in user. Single user: the first account is the owner. */
export function changeOwnerSettings(input: SettingsInput = {}): AppSettings {
  const owner = getDb().select({ id: users.id }).from(users).orderBy(asc(users.id)).get();
  if (!owner) throw notFound("No account yet.");
  updateSettings(owner.id, input);
  return publicSettings(settingsFor(owner.id));
}

/** The app's "today". Single user: the one settings row decides when the day ends. */
export function currentDay(now = new Date()): string {
  const row = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get();
  return dayFor(now, row?.dayEndHour ?? DEFAULT_DAY_END_HOUR);
}

/** Where now sits in the app's day: the day itself and Dublin's wall-clock time. */
export function currentClock(now = new Date()): DayClock {
  const row = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get();
  return dayClock(now, row?.dayEndHour ?? DEFAULT_DAY_END_HOUR);
}

/** The first day of the week, for figures that go by week. */
export function currentWeekStart(): Settings["weekStart"] {
  return getDb().select({ weekStart: settings.weekStart }).from(settings).get()?.weekStart ?? "monday";
}
