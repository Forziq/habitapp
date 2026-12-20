// Focus timer and "I'm stuck" (§3).

/** Minutes. "Just 5 minutes" is the default. */
export const FOCUS_PRESETS = [5, 15, 25, 50] as const;
export type FocusPreset = (typeof FOCUS_PRESETS)[number];
export const DEFAULT_PRESET: FocusPreset = 5;

export const STUCK_REASONS = ["bored", "overwhelmed", "unclear", "tired"] as const;
export type StuckReason = (typeof STUCK_REASONS)[number];

export const STUCK_LABELS: Record<StuckReason, string> = { bored: "Bored", overwhelmed: "Overwhelmed", unclear: "Unclear", tired: "Tired" };

/** What the app offers after a reason: a split for a task that's too big or vague, lower energy when tired. */
export function stuckOffers(reason: StuckReason): { split: boolean; lowEnergy: boolean } {
  return { split: reason === "unclear" || reason === "overwhelmed", lowEnergy: reason === "tired" };
}

/** Whole minutes a session counts: the time it ran, never more than its preset. */
export function focusMinutes(startedAt: Date, preset: number, end: Date): number {
  const ran = Math.floor((end.getTime() - startedAt.getTime()) / 60_000);
  return Math.max(0, Math.min(preset, ran));
}

/** When a session started at `startedAt` is up. */
export function focusEndsAt(startedAt: Date, preset: number): Date {
  return new Date(startedAt.getTime() + preset * 60_000);
}
