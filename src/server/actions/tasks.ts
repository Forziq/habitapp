"use server";

import * as tasks from "@/server/services/tasks";
import { runService, type ActionResult } from "./result";

export async function createTask(input: tasks.TaskInput): Promise<ActionResult> {
  return runService(() => tasks.createTask(input));
}

export async function updateTask(taskId: number, input: tasks.TaskPatch): Promise<ActionResult> {
  return runService(() => tasks.updateTask(taskId, input));
}

export async function setTaskCompleted(taskId: number, completed: boolean): Promise<ActionResult> {
  return runService(() => tasks.setTaskCompleted(taskId, completed));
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
