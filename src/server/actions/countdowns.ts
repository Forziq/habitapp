"use server";

import { env } from "@/server/env";
import * as countdowns from "@/server/services/countdowns";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function createCountdown(input: countdowns.CountdownInput): Promise<ActionResult> {
  return runService(() => countdowns.createCountdown(input));
}

export async function updateCountdown(countdownId: number, input: countdowns.CountdownPatch): Promise<ActionResult> {
  return runService(() => countdowns.updateCountdown(countdownId, input));
}

export async function deleteCountdown(countdownId: number): Promise<ActionResult> {
  return runService(() => countdowns.deleteCountdown(countdownId));
}

export async function restoreCountdown(countdownId: number): Promise<ActionResult> {
  return runService(() => countdowns.restoreCountdown(countdownId));
}

export async function reorderCountdowns(ids: number[]): Promise<ActionResult> {
  return runService(() => countdowns.reorderCountdowns(ids));
}

/** The widget's script with a new token in it, which can only be read this once. */
export async function countdownScript(): Promise<ActionResult<{ script: string }>> {
  return runServiceFor(() => countdowns.countdownScript(new URL(env.appUrl).origin));
}
