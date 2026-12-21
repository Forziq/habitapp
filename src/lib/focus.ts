// Focus timer and "I'm stuck" (§3).

/** Minutes. "Just 5 minutes" is the default. */
export const FOCUS_PRESETS = [5, 15, 25, 50] as const;
export type FocusPreset = (typeof FOCUS_PRESETS)[number];
export const DEFAULT_PRESET: FocusPreset = 5;

export const STUCK_REASONS = ["bored", "overwhelmed", "unclear", "tired"] as const;
export type StuckReason = (typeof STUCK_REASONS)[number];

export const STUCK_LABELS: Record<StuckReason, string> = { bored: "Bored", overwhelmed: "Overwhelmed", unclear: "Unclear", tired: "Tired" };

/** What each reason does about it. The Now card keeps showing it as a tip. */
export const STUCK_FIXES: Record<StuckReason, string> = {
  bored: "Just 5 minutes of it",
  overwhelmed: "Do the smallest piece you can name",
  unclear: "Write down the one question",
  tired: "Switch to something lighter",
};

/** What the app offers after a reason: a split for a task that's too big or vague, lower energy when tired. */
export function stuckOffers(reason: StuckReason): { split: boolean; lowEnergy: boolean } {
  return { split: reason === "unclear" || reason === "overwhelmed", lowEnergy: reason === "tired" };
}

/** Minutes the focus ring fills up to: two hours. */
export const FOCUS_GOAL_MIN = 120;

export type FocusTimes = {
  startedAt: Date;
  preset: number;
  /** Set while it's paused. */
  pausedAt: Date | null;
  /** Milliseconds of the pauses that are over. */
  pausedMs: number;
};

/** When it ends by itself. While paused that keeps moving: it's the end if it carried on `now`. */
export function focusEndsAt({ startedAt, preset, pausedAt, pausedMs }: FocusTimes, now: Date): Date {
  const pausing = pausedAt ? Math.max(0, now.getTime() - pausedAt.getTime()) : 0;
  return new Date(startedAt.getTime() + preset * 60_000 + pausedMs + pausing);
}

/** Milliseconds still to go, between 0 and the whole preset. */
export function focusLeft(session: FocusTimes, now: Date): number {
  return Math.min(session.preset * 60_000, Math.max(0, focusEndsAt(session, now).getTime() - now.getTime()));
}

/** Whole minutes a session counts: the time it ran without its pauses, never more than its preset. */
export function focusMinutes(session: FocusTimes, now: Date): number {
  return Math.floor((session.preset * 60_000 - focusLeft(session, now)) / 60_000);
}
