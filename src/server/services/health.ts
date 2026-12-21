import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { habits, healthDays, type HealthDay } from "@/db/schema";
import { addDays } from "@/lib/day";
import { HEALTH_INFO, HEALTH_METRICS, healthMayChange, healthValue, type HealthMetrics } from "@/lib/health";
import { invalid, parseInput } from "./errors";
import { logRow, saveDay } from "./habits";
import { currentDay } from "./settings";
import { calendarDate } from "./validation";

/** Health can fill in this many days back, for a phone that missed a night. */
export const HEALTH_DAYS_BACK = 7;

const metric = (name: (typeof HEALTH_METRICS)[number], what: string) =>
  z.number().min(0).max(HEALTH_INFO[name].max).optional().describe(`${what} Rounded to a whole number.`);

export const healthInput = z.object({
  date: calendarDate.optional().describe(`The day the figures are for, YYYY-MM-DD. Today if left out. Up to ${HEALTH_DAYS_BACK} days back.`),
  steps: metric("steps", "Steps that day."),
  sleepMinutes: metric("sleepMinutes", "Minutes asleep the night before."),
  workouts: metric("workouts", "Workouts that day."),
  mindfulMinutes: metric("mindfulMinutes", "Mindful minutes that day."),
});

export type HealthSync = {
  date: string;
  /** Habits Health has ticked that day, this time or before. */
  ticked: string[];
  /** Linked habits whose figure was sent but hasn't reached the goal. */
  notYet: string[];
  /** Linked habits left alone because the user set the day themselves. */
  keptManual: string[];
  text: string;
};

const listFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });

/**
 * Ticks the habits linked to the metrics sent. Health only changes its own ticks: a day the user
 * logged, skipped or cleared stays as it is. Metrics that weren't sent leave their habits alone,
 * so the figures can come in several requests.
 */
export function syncHealth(input: z.input<typeof healthInput>, today = currentDay()): HealthSync {
  const { date = today, ...sent } = parseInput(healthInput, input);
  if (date > today) throw invalid("That day hasn't come yet.");
  if (date < addDays(today, -HEALTH_DAYS_BACK)) throw invalid(`Health can only fill in the last ${HEALTH_DAYS_BACK} days.`);
  const metrics: HealthMetrics = Object.fromEntries(Object.entries(sent).filter(([, value]) => value !== undefined));
  if (Object.keys(metrics).length === 0) throw invalid("Send at least one of steps, sleepMinutes, workouts or mindfulMinutes.");

  const result: HealthSync = { date, ticked: [], notYet: [], keptManual: [], text: "" };
  const db = getDb();
  const linked = db
    .select()
    .from(habits)
    .where(and(isNull(habits.archivedAt), isNotNull(habits.healthMetric)))
    .orderBy(asc(habits.sortOrder), asc(habits.id))
    .all();
  db.transaction((tx) => {
    const figures = Object.fromEntries(Object.entries(metrics).map(([name, value]) => [name, Math.round(value)]));
    const updatedAt = new Date();
    tx.insert(healthDays)
      .values({ date, ...figures, updatedAt })
      .onConflictDoUpdate({ target: healthDays.date, set: { ...figures, updatedAt } })
      .run();
    for (const habit of linked) {
      const value = healthValue(habit, metrics);
      if (value === null) continue;
      const row = logRow(habit.id, date);
      if (!healthMayChange(row)) {
        result.keptManual.push(habit.name);
        continue;
      }
      const note = row?.note ?? "";
      saveDay(habit.id, date, { value, status: "done", note, source: value > 0 ? "health" : (row?.source ?? "manual") });
      (value > 0 ? result.ticked : result.notYet).push(habit.name);
    }
  });
  result.text = describe(result, Object.keys(metrics).length);
  return result;
}

/** What Health sent for a day, or null if nothing came. */
export function healthOn(date: string): HealthDay | null {
  return getDb().select().from(healthDays).where(eq(healthDays.date, date)).get() ?? null;
}

function describe({ ticked, notYet, keptManual }: HealthSync, sentCount: number): string {
  if (ticked.length + notYet.length + keptManual.length === 0) {
    return sentCount === 1 ? "Got it. No habit is linked to that yet." : "Got it. No habit is linked to those yet.";
  }
  const parts = [];
  if (ticked.length) parts.push(`Ticked ${listFormat.format(ticked)}.`);
  if (notYet.length) parts.push(`Not there yet: ${listFormat.format(notYet)}.`);
  if (keptManual.length) parts.push(`Left as you set ${keptManual.length === 1 ? "it" : "them"}: ${listFormat.format(keptManual)}.`);
  return parts.join(" ");
}
