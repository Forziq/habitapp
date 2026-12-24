"use server";

import type { BrainKind } from "@/lib/brain";
import type { InboxDestination } from "@/lib/capture";
import { requireUser } from "@/server/auth/session";
import { uploadUrl } from "@/server/media-links";
import * as aiQueue from "@/server/services/ai-queue";
import * as inbox from "@/server/services/inbox";
import { runService, runServiceFor, type ActionResult } from "./result";

/** photoKey: a photo already uploaded through captureUploadUrl. */
export async function addCapture(text: string, photoKey: string | null = null): Promise<ActionResult> {
  return runService(() => inbox.addCapture(text, photoKey));
}

/** A signed link the browser uploads the capture's photo to. */
export async function captureUploadUrl(): Promise<ActionResult<{ url: string }>> {
  await requireUser();
  return { ok: true, data: { url: uploadUrl({ kind: "capture" }) } };
}

/** Returns the task's title when the item became one, for the toast. about: who it's about when it goes to a person, or what it is when it goes to Brain. */
export async function sortInboxItem(itemId: number, destination: InboxDestination, about: { personId?: number; brainKind?: BrainKind } = {}): Promise<ActionResult<{ taskTitle: string | null }>> {
  return runServiceFor(() => ({ taskTitle: inbox.sortInboxItem(itemId, destination, {}, "hand", about.personId, about.brainKind).task?.title ?? null }));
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
