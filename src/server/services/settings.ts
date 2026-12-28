import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { settings, users, type Settings } from "@/db/schema";
import { ACCENT_SLOTS, DEFAULT_ACCENT } from "@/lib/accent";
import { CLAUDE_MODULES, accessOffMessage, type ClaudeModule } from "@/lib/claude-access";
import { ALLOWANCE_RANGE, FALL_ASLEEP_RANGE } from "@/lib/sleep";
import { TRADING_MODES, TRADING_SIDES, type TradingMode } from "@/lib/trading";
import { newsFilter, type NewsFilter } from "@/lib/news";
import { DEFAULT_POSITION_SIZING, positionSizing, type PositionSizing } from "@/lib/position-size";
import { calmFields, calmOf, DEFAULT_CALM, type TradingCalm } from "@/lib/trading-calm";
import { IDEA_SORTS } from "@/lib/brain";
import { PAGE_MOTIONS } from "@/lib/motion";
import { appDayRange, dayClock, dayFor, type DayClock } from "@/lib/day";
import { notFound, parseInput, ServiceError } from "./errors";
import { timeOfDay } from "./validation";

const DEFAULT_DAY_END_HOUR = 4;
const DEFAULT_REVIEW_DAY = 6;

const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, `Use a colour like ${DEFAULT_ACCENT}.`);

export const settingsFields = z.object({
  dayEndHour: z.number().int().min(0).max(6).describe("Hour the day ends at, 0 to 6. Ticks before it count for the day before."),
  morningTime: timeOfDay,
  morningOn: z.boolean(),
  eveningTime: timeOfDay,
  eveningOn: z.boolean(),
  accent: colour.describe("Accent colour as #rrggbb. The app works out a shade of it for light and for dark mode that always reads."),
  accentSlots: z
    .array(z.object({ colour, name: z.string().trim().min(1, "Give the colour a name.").max(20) }))
    .max(ACCENT_SLOTS, `Keep ${ACCENT_SLOTS} colours at most.`)
    .describe("The user's own accent colours, kept in Settings to choose from. Sending the list replaces it."),
  theme: z.enum(["system", "light", "dark"]).describe("system follows the device."),
  darkStyle: z.enum(["graphite", "black"]).describe("How dark mode looks. black is a pure black page."),
  motion: z.enum(["full", "calm"]).describe("calm keeps counting and charts and drops the other animations."),
  pageMotion: z.enum(PAGE_MOTIONS).describe("How one page makes way for the next. depth: the old one sinks back as the new one settles. glide: pages slide the way he moves in the sidebar. calm motion only fades."),
  weekStart: z.enum(["monday", "sunday"]),
  calendarBirthdays: z.boolean().describe("Birthdays of the people in Brain in the calendar link. Upcoming in the app always has them."),
  calendarCountdowns: z.boolean().describe("Countdowns in the calendar link. Upcoming in the app always has them."),
  ideaSort: z.enum(IDEA_SORTS).describe("How the Ideas shelf in Brain is sorted."),
  habitsInReminders: z.boolean().describe("Show today's check habits as a list called Habits today in Apple Reminders."),
  streakAlertOn: z.boolean().describe("Send one notification late in the day when a habit with a streak is still open."),
  streakAlertTime: timeOfDay.describe("When the streak notification is sent, HH:MM in Dublin time."),
  windDownOn: z.boolean().describe("Send one notification to start the wind-down. Always sent, unless the day's wind-down is finished already."),
  windDownTime: timeOfDay.describe("When the wind-down notification is sent, HH:MM in Dublin time."),
  reviewOn: z.boolean().describe("Send one notification a week that opens the weekly review. Not sent once that week's review is saved."),
  reviewDay: z.number().int().min(0).max(6).describe("The day the weekly review's notification is sent: 0 Monday to 6 Sunday. From Friday on in the week it looks back on that week, before that on the week before."),
  reviewTime: timeOfDay.describe("When it is sent, HH:MM in Dublin time."),
  parcelsOn: z.boolean().describe("Send a notification when a parcel is out for delivery, ready to collect or has a problem."),
  tradingOpenTime: timeOfDay.describe("When New York usually opens, HH:MM in Dublin time. The cockpit shows it on weekdays once the trading journal is in use, an hour earlier in the weeks when only one side has changed its clocks."),
  tradingMode: z.enum(TRADING_MODES).describe("What the Trading tab shows, and what a new trade or plan is unless it says so: paper (a demo account) or live (real money)."),
  tradingSide: z.enum(TRADING_SIDES).describe("Which half of the trading journal the app opens on: futures_forex or solana. It follows the switch on the Trading page."),
  newsFilter: newsFilter.describe("Which events the news on the Trading tab shows: expected impact, types, currencies, and the view it opens on. Sending it replaces all four."),
  positionSizing: positionSizing.describe("What the position size calculator starts from. Sending it replaces all of it."),
  ...calmFields,
  sleepWakeDefault: timeOfDay
    .nullable()
    .describe("Wake-up time for mornings without their own, HH:MM. null: no default, so the bedtime Shortcut asks for one."),
  sleepFallAsleepMin: z
    .number()
    .int()
    .min(FALL_ASLEEP_RANGE.min)
    .max(FALL_ASLEEP_RANGE.max)
    .describe("Minutes it takes to fall asleep, added before the first sleep cycle."),
  sleepAllowanceMin: z
    .number()
    .int()
    .min(ALLOWANCE_RANGE.min)
    .max(ALLOWANCE_RANGE.max)
    .describe("Minutes the alarm may go past the wake-up time to end on a whole cycle."),
});
export const settingsInput = settingsFields.partial();

export type AppSettings = z.output<typeof settingsFields>;

export type SettingsInput = z.input<typeof settingsInput>;

/** Settings for the user, creating the default row if needed. */
export function settingsFor(userId: number): Settings {
  const db = getDb();
  const row = db.select().from(settings).where(eq(settings.userId, userId)).get();
  if (row) return row;
  return db.insert(settings).values({ userId, accent: DEFAULT_ACCENT }).returning().get();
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

/** The hour the app's day ends at. */
export function currentDayEndHour(): number {
  return getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? DEFAULT_DAY_END_HOUR;
}

/** The app day `now` is in, and when it started and ends. */
export function currentDayRange(now = new Date()): { day: string; start: Date; end: Date } {
  const row = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get();
  const dayEndHour = row?.dayEndHour ?? DEFAULT_DAY_END_HOUR;
  const day = dayFor(now, dayEndHour);
  return { day, ...appDayRange(day, dayEndHour) };
}

/** Where now sits in the app's day: the day itself and Dublin's wall-clock time. */
export function currentClock(now = new Date()): DayClock {
  const row = getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get();
  return dayClock(now, row?.dayEndHour ?? DEFAULT_DAY_END_HOUR);
}

/** What the Trading tab shows, and what a new trade is unless it says so. */
export function currentTradingMode(): TradingMode {
  return getDb().select({ mode: settings.tradingMode }).from(settings).get()?.mode ?? "paper";
}

/** Which news Egor wants to see. */
export function currentNewsFilter(): NewsFilter | undefined {
  return getDb().select({ filter: settings.newsFilter }).from(settings).get()?.filter;
}

/** What the position size calculator remembers. */
export function currentPositionSizing(): PositionSizing {
  return getDb().select({ sizing: settings.positionSizing }).from(settings).get()?.sizing ?? DEFAULT_POSITION_SIZING;
}

/** How loud results are in the trading journal. */
export function currentTradingCalm(): TradingCalm {
  const row = getDb().select().from(settings).get();
  return row ? calmOf(row) : DEFAULT_CALM;
}

/** The first day of the week, for figures that go by week. */
export function currentWeekStart(): Settings["weekStart"] {
  return getDb().select({ weekStart: settings.weekStart }).from(settings).get()?.weekStart ?? "monday";
}

/** The day of the weekly review: 0 = Monday … 6 = Sunday. */
export function currentReviewDay(): number {
  return getDb().select({ day: settings.reviewDay }).from(settings).get()?.day ?? DEFAULT_REVIEW_DAY;
}

/** Modules whose tools Claude may not use (Settings → Integrations). */
export function claudeModulesOff(): ClaudeModule[] {
  return getDb().select({ off: settings.claudeModulesOff }).from(settings).get()?.off ?? [];
}

/** Only the app can change these: Claude can't switch its own access back on. */
export function setClaudeAccess(userId: number, module: ClaudeModule, on: boolean): void {
  const which = parseInput(z.enum(CLAUDE_MODULES), module);
  const off = new Set(settingsFor(userId).claudeModulesOff);
  if (on) off.delete(which);
  else off.add(which);
  getDb()
    .update(settings)
    .set({ claudeModulesOff: CLAUDE_MODULES.filter((m) => off.has(m)) })
    .where(eq(settings.userId, userId))
    .run();
}

/** Throws when Claude's access to the module is switched off. */
export function requireClaudeAccess(module: ClaudeModule): void {
  if (claudeModulesOff().includes(module)) throw new ServiceError("forbidden", accessOffMessage(module));
}
