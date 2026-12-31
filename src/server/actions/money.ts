"use server";

import type { Currency } from "@/lib/money";
import { uploadUrl } from "@/server/media-links";
import { enqueueJob } from "@/server/services/ai-queue";
import * as money from "@/server/services/money";
import { moneyExport, type ExportInput } from "@/server/services/money-export";
import { deleteMoneyShot } from "@/server/services/money-shots";
import * as splits from "@/server/services/splits";
import * as statements from "@/server/services/statement-import";
import * as subscriptions from "@/server/services/subscriptions";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

export async function createEntry(input: money.EntryInput): Promise<ActionResult> {
  return runService(() => money.createEntry(input));
}

export async function updateEntry(entryId: number, input: money.EntryInput): Promise<ActionResult> {
  return runService(() => money.updateEntry(entryId, input));
}

/** What an expense was for, when Claude wasn't sure. */
export async function categoriseEntry(entryId: number, category: string): Promise<ActionResult> {
  return runService(() => money.categoriseEntries([{ id: entryId, category }]));
}

export async function deleteEntry(entryId: number): Promise<ActionResult> {
  return runService(() => money.deleteEntry(entryId));
}

export async function restoreEntry(entryId: number): Promise<ActionResult> {
  return runService(() => money.restoreEntry(entryId));
}

export async function createMoneyList(input: money.ListInput): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => money.createMoneyList(input));
}

export async function updateMoneyList(listId: number, input: money.ListInput): Promise<ActionResult> {
  return runService(() => money.updateMoneyList(listId, input));
}

export async function archiveMoneyList(listId: number, archived: boolean): Promise<ActionResult> {
  return runService(() => money.archiveMoneyList(listId, archived));
}

export async function reorderMoneyLists(ids: number[]): Promise<ActionResult> {
  return runService(() => money.reorderMoneyLists(ids));
}

export async function createSubscription(input: subscriptions.SubscriptionInput): Promise<ActionResult> {
  return runService(() => subscriptions.createSubscription(input));
}

export async function updateSubscription(subscriptionId: number, input: subscriptions.SubscriptionInput): Promise<ActionResult> {
  return runService(() => subscriptions.updateSubscription(subscriptionId, input));
}

export async function refuseSuggestion(input: { name: string; amount: number; currency: Currency }): Promise<ActionResult> {
  return runService(() => subscriptions.refuseSuggestion(input));
}

export async function unrefuseSuggestion(input: { name: string; amount: number; currency: Currency }): Promise<ActionResult> {
  return runService(() => subscriptions.unrefuseSuggestion(input));
}

export async function deleteSubscription(subscriptionId: number): Promise<ActionResult> {
  return runService(() => subscriptions.deleteSubscription(subscriptionId));
}

export async function restoreSubscription(subscriptionId: number): Promise<ActionResult> {
  return runService(() => subscriptions.restoreSubscription(subscriptionId));
}

export async function createSplitGroup(input: splits.SplitGroupInput): Promise<ActionResult> {
  return runService(() => splits.createSplitGroup(input));
}

export async function updateSplitGroup(groupId: number, input: splits.SplitGroupInput): Promise<ActionResult> {
  return runService(() => splits.updateSplitGroup(groupId, input));
}

export async function archiveSplitGroup(groupId: number, archived: boolean): Promise<ActionResult> {
  return runService(() => splits.archiveSplitGroup(groupId, archived));
}

/** The calculator opens on it next time. Nothing on the screen changes. */
export async function pickSplitGroup(groupId: number): Promise<ActionResult> {
  const result = await askService(() => splits.pickSplitGroup(groupId));
  return result.ok ? { ok: true } : result;
}

/** The amount as it was typed. */
export async function saveSplit(input: { groupId: number; amount: string }): Promise<ActionResult<{ id: number }>> {
  return runServiceFor(() => ({ id: splits.saveSplit(input).id }));
}

export async function deleteSavedSplit(splitId: number): Promise<ActionResult> {
  return runService(() => splits.deleteSavedSplit(splitId));
}

export async function restoreSavedSplit(splitId: number): Promise<ActionResult> {
  return runService(() => splits.restoreSavedSplit(splitId));
}

/** A signed link the browser uploads a screenshot of a banking app to. Its arrival queues it for Claude. */
export async function moneyShotUploadUrl(): Promise<ActionResult<{ url: string }>> {
  return askService(() => ({ url: uploadUrl({ kind: "money" }) }));
}

/** Claude left it: asks again. */
export async function queueMoneyShot(shotId: number): Promise<ActionResult> {
  return runService(() => enqueueJob("read_money", shotId));
}

export async function deleteShot(shotId: number): Promise<ActionResult> {
  return runService(() => deleteMoneyShot(shotId));
}

/** Reads a bank statement without saving anything. The file isn't kept. */
export async function previewStatement(csv: string): Promise<ActionResult<statements.StatementPreview>> {
  return askService(() => statements.previewStatement(csv));
}

export async function importStatement(input: statements.StatementInput): Promise<ActionResult<{ ids: number[] }>> {
  return runServiceFor(() => statements.importStatement(input));
}

export async function removeImported(ids: number[]): Promise<ActionResult> {
  return runService(() => statements.removeImported(ids));
}

/** What an export would hold, before it's downloaded. */
export async function previewExport(input: ExportInput): Promise<ActionResult<{ entries: number; totals: money.Sum[] }>> {
  return askService(() => {
    const { entries, totals } = moneyExport(input);
    return { entries: entries.length, totals: totals.map(({ currency, expense, income }) => ({ currency, expense, income })) };
  });
}
