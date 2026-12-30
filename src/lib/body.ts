// Body (§11): a week of sleep, steps and workouts, and what it came to.
export type BodyDay = {
  date: string;
  /** Minutes asleep the night before. null: neither Health nor an alarm says. */
  sleepMinutes: number | null;
  /** sleepMinutes is worked out from the alarm. */
  sleepEstimated: boolean;
  steps: number | null;
  /** Health counted a workout, or the workout habit is ticked. */
  workout: boolean;
};

export type BodySummary = {
  /** Minutes a night, over the nights there are. */
  sleep: number | null;
  /** How many of those nights are an estimate, and how many there are. */
  estimated: number;
  nights: number;
  /** Steps a day, over the days that are over: today still grows. */
  steps: number | null;
  /** Days with a workout. */
  workouts: number;
};

function average(figures: (number | null)[]): number | null {
  const known = figures.filter((figure) => figure !== null);
  return known.length === 0 ? null : Math.round(known.reduce((sum, figure) => sum + figure, 0) / known.length);
}

export function bodySummary(days: BodyDay[], today: string): BodySummary {
  return {
    sleep: average(days.map((day) => day.sleepMinutes)),
    estimated: days.filter((day) => day.sleepEstimated).length,
    nights: days.filter((day) => day.sleepMinutes !== null).length,
    steps: average(days.filter((day) => day.date < today).map((day) => day.steps)),
    workouts: days.filter((day) => day.workout).length,
  };
}
