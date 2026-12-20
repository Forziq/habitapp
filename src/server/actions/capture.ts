"use server";

import type { InboxDestination } from "@/lib/capture";
import * as aiQueue from "@/server/services/ai-queue";
import * as inbox from "@/server/services/inbox";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function addCapture(text: string): Promise<ActionResult> {
  return runService(() => inbox.addCapture(text));
}

/** Returns the task's title when the item became one, for the toast. */
export async function sortInboxItem(itemId: number, destination: InboxDestination): Promise<ActionResult<{ taskTitle: string | null }>> {
  return runServiceFor(() => ({ taskTitle: inbox.sortInboxItem(itemId, destination).task?.title ?? null }));
}

/** Undo for Delete. */
export async function restoreInboxItem(itemId: number): Promise<ActionResult> {
  return runService(() => inbox.restoreInboxItem(itemId));
}

export async function queueInboxSort(itemIds: number[]): Promise<ActionResult> {
  return runService(() => aiQueue.queueInboxSort(itemIds));
}

export async function cancelInboxSort(itemId: number): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob("sort_inbox", itemId));
}

export async function queueSplit(taskId: number): Promise<ActionResult> {
  return runService(() => aiQueue.enqueueJob("split_task", taskId));
}

export async function cancelSplit(taskId: number): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob("split_task", taskId));
}
