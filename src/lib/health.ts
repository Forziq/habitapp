// Ticking habits from Apple Health: what a phone can send and when a habit counts as done.

export const HEALTH_METRICS = ["steps", "sleepMinutes", "workouts", "mindfulMinutes"] as const;
export type HealthMetric = (typeof HEALTH_METRICS)[number];

/** Who set a day's value. A manual entry always wins over Health. */
export const LOG_SOURCES = ["manual", "health"] as const;
export type LogSource = (typeof LOG_SOURCES)[number];

export const HEALTH_INFO: Record<HealthMetric, { label: string; unit: string; max: number; suggested: number }> = {
  steps: { label: "Steps", unit: "steps", max: 200_000, suggested: 8000 },
  sleepMinutes: { label: "Sleep", unit: "min asleep", max: 1440, suggested: 420 },
  workouts: { label: "Workouts", unit: "workouts", max: 50, suggested: 1 },
  mindfulMinutes: { label: "Mindful", unit: "mindful min", max: 1440, suggested: 10 },
};

export type HealthRule = { type: "check" | "count" | "duration" | "quit"; target: number; healthMetric: HealthMetric | null; healthThreshold: number | null };

export type HealthMetrics = Partial<Record<HealthMetric, number>>;

/**
 * The value Health gives a habit for a day: done (a tick, or the whole target) once the metric
 * reaches the threshold, 0 below it, null when the habit isn't linked or the metric wasn't sent.
 */
export function healthValue(habit: HealthRule, metrics: HealthMetrics): number | null {
  if (habit.type === "quit" || habit.healthMetric === null || habit.healthThreshold === null) return null;
  const sent = metrics[habit.healthMetric];
  if (sent === undefined) return null;
  if (Math.round(sent) < habit.healthThreshold) return 0;
  return habit.type === "check" ? 1 : habit.target;
}

/** "8,000 steps" */
export function healthGoal(metric: HealthMetric, threshold: number): string {
  return `${threshold.toLocaleString("en-GB")} ${HEALTH_INFO[metric].unit}`;
}

/**
 * What Health may do with a day the habit already has a row for. Health owns its own ticks;
 * a value or skip the user set, or a Health tick the user cleared, stays as it is.
 */
export function healthMayChange(row: { source: LogSource; value: number; status: "done" | "skipped"; note: string } | undefined): boolean {
  if (!row || row.source === "health") return true;
  // A manual row with no value is either a note alone (fine to tick) or a cleared Health tick.
  return row.status === "done" && row.value === 0 && row.note !== "";
}
