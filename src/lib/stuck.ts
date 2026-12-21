// "I'm stuck" on a task (§3).
export const STUCK_REASONS = ["bored", "overwhelmed", "unclear", "tired"] as const;
export type StuckReason = (typeof STUCK_REASONS)[number];

export const STUCK_LABELS: Record<StuckReason, string> = { bored: "Bored", overwhelmed: "Overwhelmed", unclear: "Unclear", tired: "Tired" };

/** What the app offers after a reason: a split for a task that's too big or vague, lower energy when tired. */
export function stuckOffers(reason: StuckReason): { split: boolean; lowEnergy: boolean } {
  return { split: reason === "unclear" || reason === "overwhelmed", lowEnergy: reason === "tired" };
}
