// Countdowns (Grow): the days Egor counts down to, with some of them on Today and on his phone's Home Screen.
import fs from "node:fs";
import path from "node:path";
import { and, asc, eq, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { countdowns, type Countdown } from "@/db/schema";
import { COCKPIT_MAX, COUNTDOWN_FORMATS, countdownState, countsTo, DEFAULT_NEAR, isNear, NEAR_DAYS, type CountdownState } from "@/lib/countdowns";
import { accentShades } from "@/lib/accent";
import { addMonthsTo, daysBetween, dublinParts } from "@/lib/day";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay, currentLook } from "./settings";
import { createWidgetToken } from "./tokens";
import { calendarDate, defined, idList, timeOfDay } from "./validation";

export type CountdownView = Pick<Countdown, "id" | "name" | "date" | "time" | "format" | "onCockpit" | "nearDays" | "yearly"> & {
  /** The date it counts to now: the next one of a yearly one. */
  next: string;
  /** By the app's day. Below zero once it's over. */
  daysLeft: number;
  state: CountdownState;
};

const countdownShape = {
  name: z.string().trim().min(1, "Give the countdown a name.").max(60),
  date: calendarDate.describe("The day it counts down to."),
  time: timeOfDay.nullable().optional().describe("Dublin time. Left out or null: the start of the day."),
  format: z.enum(COUNTDOWN_FORMATS).optional().describe("days: \"12 days\". months: \"2 months, 3 days\". live: days, hours, minutes and seconds. Default: days."),
  onCockpit: z.boolean().optional().describe(`On Today, ${COCKPIT_MAX} at most. Default: false.`),
  nearDays: z.literal(NEAR_DAYS).nullable().optional().describe(`Days before its date that it moves to the top of Today. null: never. Default: ${DEFAULT_NEAR}.`),
  yearly: z.boolean().optional().describe("Comes back every year. Default: false."),
};
export const countdownInput = z.strictObject(countdownShape);
export type CountdownInput = z.input<typeof countdownInput>;
export const countdownPatch = countdownInput.partial();
export type CountdownPatch = z.input<typeof countdownPatch>;

export function countdownRows(): Countdown[] {
  return getDb().select().from(countdowns).where(isNull(countdowns.deletedAt)).orderBy(asc(countdowns.sortOrder), asc(countdowns.id)).all();
}

function requireRow(countdownId: number): Countdown {
  const row = getDb().select().from(countdowns).where(and(eq(countdowns.id, countdownId), isNull(countdowns.deletedAt))).get();
  if (!row) throw notFound("Unknown countdown.");
  return row;
}

function toView({ id, name, date, time, format, onCockpit, nearDays, yearly }: Countdown, today: string): CountdownView {
  const one = { date, time, yearly };
  const next = countsTo(one, today);
  return { id, name, date, time, format, onCockpit, nearDays, yearly, next, daysLeft: daysBetween(today, next), state: countdownState(one, { now: Date.now(), today }) };
}

/** All of them in Egor's order, those that are over too. */
export function listCountdowns(today = currentDay()): CountdownView[] {
  return countdownRows().map((row) => toView(row, today));
}

/** The ones on Today, without those that are over: near their date first, the nearest at the top. */
export function cockpitCountdowns(today = currentDay()): { near: CountdownView[]; others: CountdownView[] } {
  const shown = listCountdowns(today).filter((one) => one.onCockpit && one.state !== "past");
  return {
    near: shown.filter((one) => isNear(one, today)).sort((a, b) => a.daysLeft - b.daysLeft),
    others: shown.filter((one) => !isNear(one, today)),
  };
}

function requireRoom(except?: number): void {
  const on = listCountdowns().filter((one) => one.onCockpit && one.state !== "past" && one.id !== except);
  if (on.length >= COCKPIT_MAX) throw invalid(`Today has ${COCKPIT_MAX} countdowns already. Take one off first: ${on.map((one) => one.name).join(", ")}.`);
}

export function createCountdown(input: CountdownInput): CountdownView {
  const values = parseInput(countdownInput, input);
  if (!values.yearly && values.date < currentDay()) throw invalid("That day is over. Choose a later one, or make it yearly.");
  if (values.onCockpit) requireRoom();
  const db = getDb();
  const last = db.select({ value: max(countdowns.sortOrder) }).from(countdowns).get()?.value ?? 0;
  return toView(db.insert(countdowns).values({ ...defined(values), sortOrder: last + 1, createdAt: new Date(), updatedAt: new Date() }).returning().get(), currentDay());
}

/** Fields that are left out stay as they are. */
export function updateCountdown(countdownId: number, input: CountdownPatch): CountdownView {
  const before = toView(requireRow(countdownId), currentDay());
  const after = { ...before, ...defined(parseInput(countdownPatch, input)) };
  const date = countsTo(after, currentDay());
  if (after.date !== before.date && date < currentDay()) throw invalid("That day is over. Choose a later one, or make it yearly.");
  const { name, time, format, onCockpit, nearDays, yearly } = after;
  // One that was over and comes back takes a place on Today again.
  if (onCockpit && date >= currentDay() && (!before.onCockpit || before.state === "past")) requireRoom(countdownId);
  return toView(getDb().update(countdowns).set({ name, date: after.date, time, format, onCockpit, nearDays, yearly, updatedAt: new Date() }).where(eq(countdowns.id, countdownId)).returning().get(), currentDay());
}

export function deleteCountdown(countdownId: number): void {
  requireRow(countdownId);
  getDb().update(countdowns).set({ deletedAt: new Date() }).where(eq(countdowns.id, countdownId)).run();
}

/** Takes back a deletion. Its place on Today may be taken by now: then it comes back without one. */
export function restoreCountdown(countdownId: number): void {
  const row = getDb().select().from(countdowns).where(eq(countdowns.id, countdownId)).get();
  if (!row) throw notFound("Unknown countdown.");
  const full = listCountdowns().filter((one) => one.onCockpit && one.state !== "past").length >= COCKPIT_MAX;
  getDb().update(countdowns).set({ deletedAt: null, ...(full && { onCockpit: false }) }).where(eq(countdowns.id, countdownId)).run();
}

export function reorderCountdowns(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((countdownId, index) => tx.update(countdowns).set({ sortOrder: index + 1 }).where(eq(countdowns.id, countdownId)).run());
  });
}

// The widget ---------------------------------------------------------------------------------

export type WidgetCountdown = Pick<Countdown, "name" | "time" | "format"> & { date: string; /** The day its ring starts from: when it was added, or the last time a yearly one was. */ since: string };
type Look = Pick<ReturnType<typeof currentLook>, "theme" | "darkStyle">;
export type WidgetData = { countdowns: WidgetCountdown[]; /** The app's accent, for light and for dark. */ accent: { light: string; dark: string } } & Look;

/** All a widget is told: what to show and when it is, the nearest first, and the look to do it in. */
export function widgetData(today = currentDay()): WidgetData {
  const shown = countdownRows()
    .map((row) => ({ ...toView(row, today), createdAt: row.createdAt }))
    .filter((one) => one.state !== "past")
    .sort((a, b) => a.next.localeCompare(b.next) || (a.time ?? "").localeCompare(b.time ?? ""));
  const look = currentLook();
  const { light, dark } = accentShades(look.accent);
  return {
    countdowns: shown.map(({ name, next, time, format, yearly, createdAt }) => {
      const added = dublinParts(createdAt).date;
      const last = yearly ? addMonthsTo(next, -12) : added;
      return { name, date: next, time, format, since: last > added ? last : added };
    }),
    theme: look.theme,
    darkStyle: look.darkStyle,
    accent: { light: light.accent, dark: dark.accent },
  };
}

const SCRIPT = path.join("integrations", "scriptable", "countdown-widget.js");
export const TOKEN_PLACEHOLDER = "PASTE_TOKEN_HERE";
export const ADDRESS_PLACEHOLDER = "https://habit.egorgrigorciuc.dev";

/** The widget's script with a new token in it. The repo only has the placeholder. */
export function countdownScript(address: string): { script: string } {
  const source = fs.readFileSync(path.join(process.cwd(), SCRIPT), "utf8");
  const { token } = createWidgetToken();
  return { script: source.replace(TOKEN_PLACEHOLDER, token).replace(ADDRESS_PLACEHOLDER, address) };
}
