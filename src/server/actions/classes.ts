"use server";

import { requireUser } from "@/server/auth/session";
import * as classes from "@/server/services/classes";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function createClass(input: classes.ClassInput): Promise<ActionResult> {
  return runService(() => classes.createClass(input));
}

export async function editClass(classId: number, scope: classes.ClassEditScope, date: string, patch: classes.ClassPatch): Promise<ActionResult> {
  return runService(() => classes.editClass(classId, scope, date, patch));
}

/** Calls a class off in the week of a date, or puts it back. */
export async function cancelClass(classId: number, date: string, cancelled: boolean): Promise<ActionResult> {
  return runService(() => classes.cancelClass(classId, date, cancelled));
}

export async function removeClass(classId: number, from: string): Promise<ActionResult> {
  return runService(() => classes.removeClass(classId, from));
}

/** Only reads, so nothing has to be refreshed. */
export async function previewTimetable(text: string): Promise<classes.TimetablePreview> {
  await requireUser();
  return classes.previewTimetable(text);
}

export async function importTimetable(text: string): Promise<ActionResult<{ added: number; skipped: number }>> {
  return runServiceFor(() => classes.importTimetableText(text));
}
