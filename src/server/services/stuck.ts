// "I'm stuck" on a task (§3).
import { z } from "zod";
import { getDb } from "@/db/client";
import { stuckLogs } from "@/db/schema";
import { STUCK_REASONS, stuckOffers, type StuckReason } from "@/lib/stuck";
import { parseInput } from "./errors";
import { requireTaskItem, type TaskItem } from "./tasks";
import { id } from "./validation";

export const stuckInput = z.strictObject({
  taskId: id,
  reason: z.enum(STUCK_REASONS).describe("bored, overwhelmed, unclear or tired."),
});

export type StuckResult = {
  id: number;
  task: TaskItem;
  reason: StuckReason;
  /** What the app offers next: "Ask Claude to split" and "Set energy to Low". */
  offers: { split: boolean; lowEnergy: boolean };
};

/** Records "I'm stuck" on a task, and says what can help. */
export function logStuck(input: z.input<typeof stuckInput>, now = new Date()): StuckResult {
  const { taskId, reason } = parseInput(stuckInput, input);
  const task = requireTaskItem(taskId);
  const { id: stuckId } = getDb().insert(stuckLogs).values({ taskId, reason, at: now }).returning().get();
  return { id: stuckId, task, reason, offers: stuckOffers(reason) };
}
