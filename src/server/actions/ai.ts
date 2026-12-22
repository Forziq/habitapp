"use server";

import { revalidatePath } from "next/cache";
import type { JobRef } from "@/lib/ai";
import { addFoundTasks as addTasks, readTasks as read, type FoundTask } from "@/server/services/ai-paste";
import { runJob, saveSteps as save, type RunResult } from "@/server/services/ai-run";
import * as spend from "@/server/services/ai-spend";
import type { TaskInput } from "@/server/services/tasks";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

export async function setAiSettings(input: spend.AiSettingsInput): Promise<ActionResult> {
  return runService((user) => spend.setAiSettings(user.id, input));
}

export async function runWithOpenRouter(job: JobRef): Promise<ActionResult<RunResult>> {
  const result = await askService(() => runJob(job));
  // A split isn't saved yet, so nothing on the screens has changed.
  if (result.ok && result.data.kind === "done") revalidatePath("/", "layout");
  return result;
}

/** The split Egor has looked at. */
export async function saveSteps(taskId: number, steps: string[]): Promise<ActionResult> {
  return runService(() => save(taskId, steps));
}

/** Reads pasted text. Nothing is saved, the text included. */
export async function readTasks(text: string): Promise<ActionResult<FoundTask[]>> {
  return askService(() => read(text));
}

export async function addFoundTasks(tasks: TaskInput[]): Promise<ActionResult<{ added: number }>> {
  return runServiceFor(() => ({ added: addTasks(tasks) }));
}
