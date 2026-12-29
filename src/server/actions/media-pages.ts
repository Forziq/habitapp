"use server";

import type { DesignTarget } from "@/lib/page-design";
import { cancelJob } from "@/server/services/ai-queue";
import * as pages from "@/server/services/media-pages";
import { askService, runService, type ActionResult } from "./result";

/** What it should feel like, into the queue. */
export async function askForDesign(target: DesignTarget, wish: string): Promise<ActionResult> {
  return runService(() => pages.wishForDesign(target, wish));
}

export async function cancelDesign(target: DesignTarget): Promise<ActionResult> {
  return runService(() => {
    const pageId = pages.pageIdOf(target);
    if (pageId !== null) cancelJob("design_page", pageId);
  });
}

/** null: the app's own page. */
export async function putDesign(target: DesignTarget, versionId: number | null): Promise<ActionResult> {
  return runService(() => pages.putDesign(target, versionId));
}

/** What the page looked like on his screen. Nothing on it changes by that. */
export async function reportDesign(pageId: number, report: Parameters<typeof pages.reportDesign>[1]): Promise<void> {
  await askService(() => pages.reportDesign(pageId, report));
}

export async function tryDesignAgain(pageId: number): Promise<ActionResult> {
  return runService(() => pages.forgetCheck(pageId));
}

export async function deleteTaste(lineId: number): Promise<ActionResult> {
  return runService(() => pages.saveTaste({ remove: [lineId] }));
}

export async function restoreTaste(lineId: number): Promise<ActionResult> {
  return runService(() => pages.restoreTaste(lineId));
}
