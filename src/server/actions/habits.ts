"use server";

import type { ReadingPrompt } from "@/lib/media";
import * as habits from "@/server/services/habits";
import { logHabit, stopHabitTimer } from "@/server/services/reading";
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

/** Returns what to ask about its book, when this got the day done. */
export async function setHabitLog(habitId: number, date: string, value: number): Promise<ActionResult<ReadingPrompt | null>> {
  return runServiceFor(() => logHabit(habitId, date, value).reading);
}

export async function skipDay(habitId: number, date: string, skipped: boolean): Promise<ActionResult> {
  return runService(() => habits.skipDay(habitId, date, skipped));
}

export async function pauseHabit(habitId: number, until: string | null): Promise<ActionResult> {
  return runService(() => habits.pauseHabit(habitId, until));
}

export async function setCheckinNote(habitId: number, date: string, note: string): Promise<ActionResult> {
  return runService(() => habits.setCheckinNote(habitId, date, note));
}

export async function startTimer(habitId: number): Promise<ActionResult> {
  return runService(() => habits.startTimer(habitId));
}

/** Returns the minutes added, and what to ask about its book when they got the day done. */
export async function stopTimer(habitId: number, save = true): Promise<ActionResult<{ minutes: number; reading: ReadingPrompt | null }>> {
  return runServiceFor(() => {
    const { minutes, reading } = stopHabitTimer(habitId, save);
    return { minutes, reading };
  });
}

export async function logSlip(habitId: number, input: { at?: string; note?: string }): Promise<ActionResult> {
  return runService(() => habits.logSlip(habitId, input));
}

export async function deleteSlip(slipId: number): Promise<ActionResult> {
  return runService(() => habits.deleteSlip(slipId));
}

