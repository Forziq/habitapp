"use server";

import * as learning from "@/server/services/learning";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function choosePlaylist(link: string): Promise<ActionResult> {
  return runService(() => learning.choosePlaylist(link));
}

/** Returns what it added, for Undo. */
export async function finishVideo(input: Parameters<typeof learning.finishVideo>[0]): Promise<ActionResult<learning.Added>> {
  return runServiceFor(() => learning.finishVideo(input).added);
}

export async function undoFinish(videoId: number, added: learning.Added): Promise<ActionResult> {
  return runService(() => learning.undoFinish(videoId, added));
}

export async function startFrom(videoId: number): Promise<ActionResult> {
  return runService(() => learning.startFrom(videoId));
}

export async function setWatched(videoId: number, watched: boolean): Promise<ActionResult> {
  return runService(() => learning.setWatched(videoId, watched));
}

export async function addMoment(input: Parameters<typeof learning.addMoment>[0]): Promise<ActionResult> {
  return runService(() => learning.addMoment(input));
}

/** removed: false puts it back. */
export async function removeMoment(momentId: number, removed: boolean): Promise<ActionResult> {
  return runService(() => learning.removeMoment(momentId, removed));
}
