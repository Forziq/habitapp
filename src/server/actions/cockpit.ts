"use server";

import * as journal from "@/server/services/journal";
import * as top from "@/server/services/top-tasks";
import { runService, type ActionResult } from "./result";

/** Replaces a day's Top 3. */
export async function setTopThree(date: string, taskIds: number[]): Promise<ActionResult> {
  return runService(() => top.setTopThree({ date, taskIds }));
}

export async function saveJournal(date: string, lines: { wentWell: string; wentBadly: string; forTomorrow: string }): Promise<ActionResult> {
  return runService(() => journal.saveJournal({ date, ...lines }));
}

export async function finishWindDown(): Promise<ActionResult> {
  return runService(() => journal.finishWindDown());
}
