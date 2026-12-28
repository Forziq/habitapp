"use server";

import * as top from "@/server/services/top-tasks";
import { runService, type ActionResult } from "./result";

/** Replaces a day's Top 3. */
export async function setTopThree(date: string, taskIds: number[]): Promise<ActionResult> {
  return runService(() => top.setTopThree({ date, taskIds }));
}
