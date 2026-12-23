"use server";

import * as grades from "@/server/services/grades";
import { runService, type ActionResult } from "./result";

export async function createAssessment(input: grades.AssessmentInput): Promise<ActionResult> {
  return runService(() => grades.createAssessment(input));
}

export async function updateAssessment(assessmentId: number, input: Omit<grades.AssessmentInput, "module">): Promise<ActionResult> {
  return runService(() => grades.updateAssessment(assessmentId, input));
}

export async function deleteAssessment(assessmentId: number): Promise<ActionResult> {
  return runService(() => grades.deleteAssessment(assessmentId));
}

export async function restoreAssessment(assessmentId: number): Promise<ActionResult> {
  return runService(() => grades.restoreAssessment(assessmentId));
}

export async function setGradeTarget(module: string, target: string): Promise<ActionResult> {
  return runService(() => grades.setGradeTarget(module, target));
}
