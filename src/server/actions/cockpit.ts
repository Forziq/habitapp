"use server";

import * as journal from "@/server/services/journal";
import * as top from "@/server/services/top-tasks";
import { runService, type ActionResult } from "./result";

/** Replaces a day's Top 3. */
export async function setTopThree(date: string, taskIds: number[]): Promise<ActionResult> {
  return runService(() => top.setTopThree({ date, taskIds }));
}

/** Puts a task on the Now card for today; null goes back to the first of the Top 3. */
export async function setNowTask(taskId: number | null): Promise<ActionResult> {
  return runService(() => top.setNowTask(taskId));
}

export async function saveJournal(date: string, lines: { wentWell: string; wentBadly: string; forTomorrow: string }): Promise<ActionResult> {
  return runService(() => journal.saveJournal({ date, ...lines }));
}

export async function finishWindDown(): Promise<ActionResult> {
  return runService(() => journal.finishWindDown());
}
