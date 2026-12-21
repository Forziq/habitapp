"use server";

import type { Energy } from "@/lib/energy";
import type { StuckReason } from "@/lib/stuck";
import { setEnergyLevel } from "@/server/services/energy";
import * as stuck from "@/server/services/stuck";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function setEnergy(level: Energy): Promise<ActionResult> {
  return runService(() => setEnergyLevel(level));
}

/** Returns what to offer next. */
export async function logStuck(taskId: number, reason: StuckReason): Promise<ActionResult<{ split: boolean; lowEnergy: boolean }>> {
  return runServiceFor(() => stuck.logStuck({ taskId, reason }).offers);
}
