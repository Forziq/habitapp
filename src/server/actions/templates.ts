"use server";

import * as templates from "@/server/services/templates";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function createTemplate(input: templates.TemplateInput): Promise<ActionResult> {
  return runService(() => templates.createTemplate(input));
}

export async function updateTemplate(templateId: number, input: templates.TemplateInput): Promise<ActionResult> {
  return runService(() => templates.updateTemplate(templateId, input));
}

/** Soft delete. The client offers Undo for 5 s. */
export async function deleteTemplate(templateId: number): Promise<ActionResult> {
  return runService(() => templates.deleteTemplate(templateId));
}

export async function restoreTemplate(templateId: number): Promise<ActionResult> {
  return runService(() => templates.restoreTemplate(templateId));
}

/** Returns how many tasks were added. */
export async function applyTemplate(templateId: number, startDate: string): Promise<ActionResult<number>> {
  return runServiceFor(() => templates.applyTemplate(templateId, startDate).tasks.length);
}
