"use server";

import { removeImage } from "@/server/media";
import { uploadUrl } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import * as tradeImport from "@/server/services/trade-import";
import * as trading from "@/server/services/trading";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function createTrade(input: trading.TradeInput): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: trading.createTrade(input).id }));
}

export async function updateTrade(input: trading.TradeUpdate): Promise<ActionResult> {
  return runService(() => trading.updateTrade(input));
}

export async function deleteTrade(tradeId: number): Promise<ActionResult> {
  return runService(() => trading.deleteTrade(tradeId));
}

export async function addComment(tradeId: number, body: string): Promise<ActionResult> {
  return runService(() => trading.addComment({ id: tradeId, body }));
}

/** A signed link the browser uploads one screenshot to. */
export async function screenshotUploadUrl(tradeId: number): Promise<ActionResult<{ url: string }>> {
  return runServiceFor(() => ({ url: uploadUrl({ kind: "trade", tradeId: trading.getTrade(tradeId).id }) }));
}

export async function removeScreenshot(screenshotId: number): Promise<ActionResult> {
  return runService(async () => {
    const { key } = trading.removeScreenshot(screenshotId);
    // The row is gone either way: a file left behind can't be reached and does no harm.
    await removeImage(key).catch((error) => reportError("[media] delete failed", error));
  });
}

export async function setScreenshotNote(id: number, note: string): Promise<ActionResult> {
  return runService(() => trading.setScreenshotNote({ id, note }));
}

export async function startSession(input: trading.SessionInput): Promise<ActionResult> {
  return runService(() => trading.startSession(input));
}

export async function addListItem(input: Parameters<typeof trading.addListItem>[0]): Promise<ActionResult> {
  return runService(() => trading.addListItem(input));
}

export async function archiveListItem(kind: trading.ListKind, itemId: number, archived: boolean): Promise<ActionResult> {
  return runService(() => trading.archiveListItem(kind, itemId, archived));
}

export async function previewImport(input: tradeImport.ImportInput): Promise<ActionResult<tradeImport.ImportPreview>> {
  return runServiceFor(() => tradeImport.previewImport(input));
}

export async function commitImport(input: tradeImport.ImportInput): Promise<ActionResult<tradeImport.ImportReport>> {
  return runServiceFor(() => tradeImport.commitImport(input));
}

export async function saveTemplate(input: Parameters<typeof tradeImport.saveTemplate>[0]): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: tradeImport.saveTemplate(input).id }));
}

export async function deleteTemplate(templateId: number): Promise<ActionResult> {
  return runService(() => tradeImport.deleteTemplate(templateId));
}
