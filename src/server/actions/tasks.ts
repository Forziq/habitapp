"use server";

import type { ReadingPrompt } from "@/lib/media";
import { finishTask } from "@/server/services/reading";
import * as tasks from "@/server/services/tasks";
import type { TaskItem } from "@/server/services/tasks";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function createTask(input: tasks.TaskInput): Promise<ActionResult> {
  return runService(() => tasks.createTask(input));
}

export async function quickAddTask(text: string, defaults?: { listId?: number; dueDate?: string | null }): Promise<ActionResult<TaskItem>> {
  return runServiceFor(() => tasks.quickAddTask(text, defaults));
}

export async function updateTask(taskId: number, input: tasks.TaskPatch, scope?: tasks.EditScope): Promise<ActionResult<TaskItem>> {
  return runServiceFor(() => tasks.updateTask(taskId, input, scope));
}

/** Returns the date of the next one if the task repeats, and what to ask about its book. */
export async function completeTask(taskId: number): Promise<ActionResult<{ nextDate: string | null; reading: ReadingPrompt | null }>> {
  return runServiceFor(() => {
    const { next, reading } = finishTask(taskId);
    return { nextDate: next?.dueDate ?? null, reading };
  });
}

export async function reopenTask(taskId: number): Promise<ActionResult> {
  return runService(() => tasks.reopenTask(taskId));
}

export async function snoozeTask(taskId: number): Promise<ActionResult> {
  return runService(() => tasks.snoozeTask(taskId));
}

export async function reorderTasks(listId: number, ids: number[]): Promise<ActionResult> {
  return runService(() => tasks.reorderTasks(listId, ids));
}

/** Soft delete. The client offers Undo for 5 s. */
export async function deleteTask(taskId: number): Promise<ActionResult> {
  return runService(() => tasks.deleteTask(taskId));
}

export async function restoreTask(taskId: number): Promise<ActionResult> {
  return runService(() => tasks.restoreTask(taskId));
}
