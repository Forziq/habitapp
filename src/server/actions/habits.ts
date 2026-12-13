"use server";

import * as habits from "@/server/services/habits";
import { runService, runServiceFor, type ActionResult } from "./result";

/** Returns the new habit's id, so the screen can offer Undo. */
export async function createHabit(input: habits.HabitInput): Promise<ActionResult<number>> {
  return runServiceFor(() => habits.createHabit(input).id);
}

export async function updateHabit(habitId: number, input: habits.HabitPatch): Promise<ActionResult> {
  return runService(() => habits.updateHabit(habitId, input));
}

export async function setHabitArchived(habitId: number, archived: boolean): Promise<ActionResult> {
  return runService(() => habits.setHabitArchived(habitId, archived));
}

export async function deleteHabit(habitId: number): Promise<ActionResult> {
  return runService(() => habits.deleteHabit(habitId));
}

export async function reorderHabits(ids: number[]): Promise<ActionResult> {
  return runService(() => habits.reorderHabits(ids));
}

export async function setHabitLog(habitId: number, date: string, value: number): Promise<ActionResult> {
  return runService(() => habits.setHabitLog(habitId, date, value));
}
