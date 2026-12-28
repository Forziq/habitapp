"use server";

import type { JobRef } from "@/lib/ai-queue";
import type { Drawing } from "@/lib/drawing";
import { practiceRules, type PracticeRules } from "@/lib/practice-rules";
import type { TradingSide } from "@/lib/trading";
import type { SizeNote } from "@/lib/trading-calm";
import { removeImage } from "@/server/media";
import { uploadUrl } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { parseInput } from "@/server/services/errors";
import { sizingStart, type SizingStart } from "@/server/services/position-size";
import { removePropRules, savePropRules, type PropInput } from "@/server/services/prop-firms";
import * as mt5 from "@/server/services/mt5";
import * as practice from "@/server/services/practice";
import * as playbook from "@/server/services/setups";
import * as tradeImport from "@/server/services/trade-import";
import * as plans from "@/server/services/trade-plans";
import * as trading from "@/server/services/trading";
import * as tradingDays from "@/server/services/trading-days";
import * as form from "@/server/services/trading-form";
import type { NewImage } from "@/server/services/trading-shared";
import * as aiQueue from "@/server/services/ai-queue";
import { createMt5Token } from "@/server/services/tokens";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

/** What the position size calculator remembers, and the day's exchange rates. */
export async function startSizing(): Promise<ActionResult<SizingStart>> {
  return askService(sizingStart);
}

/** onClock: it's one of today's and has its details, so the journal's page shows it where he is. */
export async function createTrade(input: trading.TradeInput, images: NewImage[]): Promise<ActionResult<{ id: number; onClock: boolean }>> {
  return runServiceFor(() => {
    const { id, day, missing, kind } = trading.createTrade(input, images);
    return { id, onClock: kind !== "backtest" && missing.length === 0 && day === trading.tradingDay(new Date()) };
  });
}

export async function updateTrade(input: trading.TradeUpdate): Promise<ActionResult> {
  return runService(() => trading.updateTrade(input));
}

export async function setTakeAgain(id: number, answer: "yes" | "no" | null): Promise<ActionResult> {
  return runService(() => trading.setTakeAgain({ id, answer }));
}

export async function deleteTrade(tradeId: number): Promise<ActionResult> {
  return runService(() => trading.deleteTrade(tradeId));
}

export async function addComment(tradeId: number, body: string): Promise<ActionResult> {
  return runService(() => trading.addComment({ id: tradeId, body }));
}

/** A signed link for a picture chosen in a form, before what it belongs to is saved. */
export async function newScreenshotUploadUrl(): Promise<ActionResult<{ url: string }>> {
  return runServiceFor(() => ({ url: uploadUrl({ kind: "journal" }) }));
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

export async function saveDrawing(id: number, drawing: Drawing): Promise<ActionResult> {
  return runService(() => trading.setScreenshotDrawing({ id, drawing }));
}

export async function createPlan(input: plans.PlanInput, images: NewImage[]): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: plans.createPlan(input, images).id }));
}

export async function updatePlan(input: plans.PlanUpdate): Promise<ActionResult> {
  return runService(() => plans.updatePlan(input));
}

export async function keepWaiting(planId: number): Promise<ActionResult> {
  return runService(() => plans.keepWaiting(planId));
}

export async function deletePlan(planId: number): Promise<ActionResult> {
  return runService(() => plans.deletePlan(planId));
}

export async function addPlanComment(planId: number, body: string): Promise<ActionResult> {
  return runService(() => plans.addPlanComment({ id: planId, body }));
}

/** after: a screenshot of what price did afterwards. */
export async function planScreenshotUploadUrl(planId: number, after: boolean): Promise<ActionResult<{ url: string }>> {
  return runServiceFor(() => ({ url: uploadUrl({ kind: "plan", planId: plans.getPlan(planId).id, after }) }));
}

export async function saveTradingDay(input: tradingDays.DayInput, images: NewImage[]): Promise<ActionResult> {
  return runService(() => tradingDays.saveTradingDay(input, images));
}

/** "Ask Claude to review", before the day is wrapped up. */
export async function requestDayReview(date: string, side: TradingSide): Promise<ActionResult> {
  return runService(() => tradingDays.requestDayReview({ date, side }));
}

export async function queueReview({ type, targetId }: JobRef): Promise<ActionResult> {
  return runService(() => aiQueue.enqueueJob(type, targetId));
}

export async function cancelReview({ type, targetId }: JobRef): Promise<ActionResult> {
  return runService(() => aiQueue.cancelJob(type, targetId));
}

export async function startSession(input: trading.SessionInput, images: NewImage[]): Promise<ActionResult> {
  return runService(() => trading.startSession(input, images));
}

export async function addListItem(input: Parameters<typeof trading.addListItem>[0]): Promise<ActionResult> {
  return runService(() => trading.addListItem(input));
}

export async function setListItemSide(kind: trading.SidedKind, itemId: number, side: TradingSide | null): Promise<ActionResult> {
  return runService(() => trading.setListItemSide(kind, itemId, side));
}

export async function archiveListItem(kind: trading.ListKind, itemId: number, archived: boolean): Promise<ActionResult> {
  return runService(() => trading.archiveListItem(kind, itemId, archived));
}

export async function updateSetup(input: Parameters<typeof playbook.updateSetup>[0]): Promise<ActionResult> {
  return runService(() => playbook.updateSetup(input));
}

export async function setupUploadUrl(setupId: number): Promise<ActionResult<{ url: string }>> {
  return runServiceFor(() => ({ url: uploadUrl({ kind: "setup", setupId: playbook.getSetup(setupId).id }) }));
}

/** Returns MetaTrader's token, which can only be shown this once. */
export async function linkMetaTrader(): Promise<ActionResult<{ token: string }>> {
  return runServiceFor(() => createMt5Token());
}

export async function setMt5Account(mt5AccountId: number, accountId: number): Promise<ActionResult> {
  return runService(() => mt5.setMt5Account(mt5AccountId, accountId));
}

export async function saveFirmRules(accountId: number, input: PropInput): Promise<ActionResult> {
  return runService(() => savePropRules(accountId, input));
}

export async function removeFirmRules(accountId: number, removed: boolean): Promise<ActionResult> {
  return runService(() => removePropRules(accountId, removed));
}

/** What a trade being written would do to its practice account. Null for any other account. */
export async function checkTrade(input: Parameters<typeof practice.checkTrade>[0]): Promise<ActionResult<practice.TradeCheck | null>> {
  return askService(() => practice.checkTrade(input));
}

/** Whether a trade risks more than usual, before it's taken. */
export async function checkSize(input: Parameters<typeof form.checkSize>[0]): Promise<ActionResult<SizeNote | null>> {
  return askService(() => form.checkSize(input));
}

export async function savePracticeRules(id: number, rules: PracticeRules, thisAttempt: boolean): Promise<ActionResult> {
  return runService(() => practice.updateRules({ id, rules: parseInput(practiceRules, rules), thisAttempt }));
}

export async function startPractice(id: number, what: "attempt" | "next_stage"): Promise<ActionResult> {
  return runService(() => practice.startPractice({ id, what, from: undefined }));
}

export async function stopPractice(id: number): Promise<ActionResult> {
  return runService(() => practice.stopAttempt(id));
}

/** amount: as he typed it. */
export async function takePracticePayout(id: number, amount: string): Promise<ActionResult> {
  return runService(() => practice.practicePayout(parseInput(practice.payoutInput, { id, amount, commit: true })));
}

export async function copyRulesToReal(input: Parameters<typeof practice.copyToReal>[0]): Promise<ActionResult<{ accountId: number }>> {
  return runServiceFor(() => practice.copyToReal(input));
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
