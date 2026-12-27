"use server";

import type { DraftSource, RecordRef } from "@/lib/brain";
import * as aiQueue from "@/server/services/ai-queue";
import * as brain from "@/server/services/brain";
import * as categories from "@/server/services/idea-categories";
import * as links from "@/server/services/links";
import type { RecordView } from "@/server/services/records";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

/** Returns the new item's id. */
export async function addBrainItem(input: brain.BrainInput): Promise<ActionResult<number>> {
  return runServiceFor(() => brain.addBrainItem(input).id);
}

export async function updateBrainItem(itemId: number, patch: brain.BrainPatch): Promise<ActionResult> {
  return runService(() => brain.updateBrainItem(itemId, patch));
}

export async function deleteBrainItem(itemId: number): Promise<ActionResult> {
  return runService(() => brain.deleteBrainItem(itemId));
}

export async function restoreBrainItem(itemId: number): Promise<ActionResult> {
  return runService(() => brain.restoreBrainItem(itemId));
}

export async function setStillTrue(itemId: number, stillTrue: boolean): Promise<ActionResult> {
  return runService(() => brain.setStillTrue(itemId, stillTrue));
}

/** "Draft a lesson" on a trade, a planned trade or a review. */
export async function queueLesson(source: DraftSource): Promise<ActionResult> {
  return runService(() => aiQueue.queueLesson(source));
}

export async function cancelLesson(source: DraftSource): Promise<ActionResult> {
  return runService(() => aiQueue.cancelLesson(source));
}

export async function keepDraft(itemId: number): Promise<ActionResult> {
  return runService(() => brain.keepDraft(itemId));
}

export async function askAbout(itemId: number, what: "expand_idea" | "find_connections"): Promise<ActionResult> {
  return runService(() => aiQueue.enqueueJob(what, itemId));
}

export async function cancelAsk(itemId: number, what: "expand_idea" | "find_connections"): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob(what, itemId));
}

/** Adds a suggested task, or lets it go. */
export async function decideTask(itemId: number, index: number, add: boolean): Promise<ActionResult> {
  return runService(() => brain.decideTask(itemId, index, add));
}

/** "Make it a task" on an idea. Returns where the task is. */
export async function taskFromIdea(itemId: number): Promise<ActionResult<string>> {
  return runServiceFor(() => {
    const { id, listId } = brain.taskFromIdea(itemId);
    return `/tasks/${listId}?task=${id}`;
  });
}

/** Reads only. */
export async function findLinkable(from: RecordRef, query: string): Promise<ActionResult<RecordView[]>> {
  return askService(() => links.linkable(from, query.slice(0, 200)));
}

export async function linkRecords(one: RecordRef, other: RecordRef): Promise<ActionResult> {
  return runService(() => links.linkRecords(one, other));
}

/** Keeps a suggested link, or takes any link away. suggested: undoes that. */
export async function setLink(linkId: number, status: links.LinkStatus): Promise<ActionResult> {
  return runService(() => links.setLink(linkId, status));
}

/** Returns the new category, to pick it straight away. */
export async function createIdeaCategory(input: categories.CategoryInput): Promise<ActionResult<categories.CategoryView>> {
  return runServiceFor(() => categories.createIdeaCategory(input));
}

export async function updateIdeaCategory(categoryId: number, input: Partial<categories.CategoryInput>): Promise<ActionResult> {
  return runService(() => categories.updateIdeaCategory(categoryId, input));
}

export async function reorderIdeaCategories(ids: number[]): Promise<ActionResult> {
  return runService(() => categories.reorderIdeaCategories(ids));
}

export async function deleteIdeaCategory(categoryId: number): Promise<ActionResult> {
  return runService(() => categories.deleteIdeaCategory(categoryId));
}

export async function restoreIdeaCategory(categoryId: number): Promise<ActionResult> {
  return runService(() => categories.restoreIdeaCategory(categoryId));
}
