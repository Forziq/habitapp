"use server";

import type { ReadingPrompt } from "@/lib/media";
import { uploadUrl } from "@/server/media-links";
import { finishTask } from "@/server/services/reading";
import * as taskImages from "@/server/services/task-images";
import * as tasks from "@/server/services/tasks";
import type { TaskItem } from "@/server/services/tasks";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

export async function createTask(input: tasks.TaskInput): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: tasks.createTask(input).id }));
}

/** A signed link the browser uploads pictures for a task's notes to. */
export async function taskImageUploadUrl(taskId: number): Promise<ActionResult<{ url: string }>> {
  return askService(() => ({ url: uploadUrl({ kind: "task", taskId: tasks.requireTaskItem(taskId).id }) }));
}

/** After an upload, which is a request of its own: refreshes the screens too. */
export async function readTaskImages(taskId: number): Promise<ActionResult<taskImages.TaskImage[]>> {
  return runServiceFor(() => tasks.requireTaskItem(taskId).images);
}

export async function removeTaskImage(imageId: number): Promise<ActionResult> {
  return runService(() => taskImages.removeTaskImage(imageId));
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
