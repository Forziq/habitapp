"use server";

import { updateHabit } from "@/server/services/habits";
import * as reading from "@/server/services/reading";
import { updateTask } from "@/server/services/tasks";
import { runService, type ActionResult } from "./result";

/** Links a habit to a book, or to none. */
export async function linkHabit(habitId: number, bookId: number | null): Promise<ActionResult> {
  return runService(() => updateHabit(habitId, { bookId }));
}

/** What the habits about a finished book are about next. */
export async function linkNextBook(bookId: number, choice: { bookId: number } | { title: string }): Promise<ActionResult> {
  return runService(() => reading.linkNextBook(bookId, choice));
}

export async function linkTask(taskId: number, bookId: number | null): Promise<ActionResult> {
  return runService(() => updateTask(taskId, { bookId }));
}

export async function logReading(input: reading.ReadingInput): Promise<ActionResult> {
  return runService(() => reading.logReading(input));
}

export async function updateReading(entryId: number, patch: { summary: string; position: string }): Promise<ActionResult> {
  return runService(() => reading.updateReading(entryId, patch));
}

export async function deleteReading(entryId: number): Promise<ActionResult> {
  return runService(() => reading.deleteReading(entryId));
}

export async function restoreReading(entryId: number): Promise<ActionResult> {
  return runService(() => reading.restoreReading(entryId));
}
