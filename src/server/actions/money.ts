"use server";

import * as money from "@/server/services/money";
import { moneyExport, type ExportInput } from "@/server/services/money-export";
import * as subscriptions from "@/server/services/subscriptions";
import { askService, runService, runServiceFor, type ActionResult } from "./result";

export async function createEntry(input: money.EntryInput): Promise<ActionResult> {
  return runService(() => money.createEntry(input));
}

export async function updateEntry(entryId: number, input: money.EntryInput): Promise<ActionResult> {
  return runService(() => money.updateEntry(entryId, input));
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

export async function deleteSubscription(subscriptionId: number): Promise<ActionResult> {
  return runService(() => subscriptions.deleteSubscription(subscriptionId));
}

export async function restoreSubscription(subscriptionId: number): Promise<ActionResult> {
  return runService(() => subscriptions.restoreSubscription(subscriptionId));
}

/** What an export would hold, before it's downloaded. */
export async function previewExport(input: ExportInput): Promise<ActionResult<{ entries: number; totals: money.Sum[] }>> {
  return askService(() => {
    const { entries, totals } = moneyExport(input);
    return { entries: entries.length, totals: totals.map(({ currency, expense, income }) => ({ currency, expense, income })) };
  });
}
