"use server";

import { requireUser } from "@/server/auth/session";
import * as changes from "@/server/services/class-changes";
import * as link from "@/server/services/class-link";
import { ServiceError } from "@/server/services/errors";
import { runService, runServiceFor, type ActionResult } from "./result";

export type LinkPreview = Awaited<ReturnType<typeof link.previewLink>>;

/** Reads the link and says what it would add. What's wrong with it comes back as the preview's error. */
export async function previewLink(url: string): Promise<LinkPreview> {
  await requireUser();
  try {
    return await link.previewLink(url);
  } catch (error) {
    if (error instanceof ServiceError) return { rows: [], skipped: 0, error: error.message };
    throw error;
  }
}

export async function connectLink(url: string): Promise<ActionResult> {
  return runService(() => link.connectLink(url));
}

/** Returns why it didn't work, or null, and how many changes there are to review. */
export async function refreshLink(): Promise<ActionResult<{ error: string | null; changes: number }>> {
  return runServiceFor(async () => ({ error: (await link.refreshLink()).error, changes: changes.listClassChanges().length }));
}

export async function acceptEmptyLink(): Promise<ActionResult> {
  return runService(() => link.acceptEmptyLink());
}

export async function disconnectLink(keepClasses: boolean): Promise<ActionResult> {
  return runService(() => link.disconnectLink(keepClasses));
}

export async function answerClassChanges(answers: changes.ClassAnswer[]): Promise<ActionResult> {
  return runService(() => changes.answerClassChanges(answers));
}
