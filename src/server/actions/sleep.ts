"use server";

import * as sleep from "@/server/services/sleep";
import { runService, type ActionResult } from "./result";

/** Sets one morning's time, or clears it (null) so the default applies. */
export async function setWakeTime(date: string, time: string | null): Promise<ActionResult> {
  return runService(() => sleep.setWakeTimes({ times: [{ date, time }] }));
}

/** The Monday prompt: saves the week's times, or with null puts the prompt off until next week. */
export async function answerWeekPrompt(times: { date: string; time: string | null }[] | null): Promise<ActionResult> {
  return runService(() => sleep.answerWeekPrompt(times));
}
