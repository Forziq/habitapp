"use server";

import type { Energy } from "@/lib/energy";
import type { FocusPreset, StuckReason } from "@/lib/focus";
import { setEnergyLevel } from "@/server/services/energy";
import * as focus from "@/server/services/focus";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function setEnergy(level: Energy): Promise<ActionResult> {
  return runService(() => setEnergyLevel(level));
}

export async function startFocus(preset: FocusPreset, taskId: number | null): Promise<ActionResult> {
  return runService(() => focus.startFocus({ preset, taskId: taskId ?? undefined }));
}

export async function pauseFocus(): Promise<ActionResult> {
  return runService(() => focus.pauseFocus());
}

export async function resumeFocus(): Promise<ActionResult> {
  return runService(() => focus.resumeFocus());
}

/** Returns the minutes that counted, for the toast. */
export async function stopFocus(): Promise<ActionResult<number>> {
  return runServiceFor(() => focus.stopFocus().session.minutes);
}

/** Returns what to offer next. */
export async function logStuck(taskId: number, reason: StuckReason): Promise<ActionResult<{ split: boolean; lowEnergy: boolean }>> {
  return runServiceFor(() => focus.logStuck({ taskId, reason }).offers);
}
