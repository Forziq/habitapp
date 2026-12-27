"use server";

import * as goals from "@/server/services/goals";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

export async function createGoal(input: goals.GoalInput): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: goals.createGoal(input).id }));
}

export async function updateGoal(goalId: number, input: goals.GoalPatch): Promise<ActionResult> {
  return runService(() => goals.updateGoal(goalId, input));
}

export async function putGoalFirst(goalId: number): Promise<ActionResult> {
  return runService(() => goals.putGoalFirst(goalId));
}

export async function deleteGoal(goalId: number): Promise<ActionResult> {
  return runService(() => goals.deleteGoal(goalId));
}

export async function restoreGoal(goalId: number): Promise<ActionResult> {
  return runService(() => goals.restoreGoal(goalId));
}

/** The background has answered for a goal that was reached. Nothing on the screen changes. */
export async function markReachedSeen(goalId: number): Promise<void> {
  await askService(() => goals.markReachedSeen(goalId));
}
