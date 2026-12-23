"use server";

import * as old from "@/server/services/solana-import";
import * as solana from "@/server/services/solana-sync";
import { createExtensionToken } from "@/server/services/tokens";
import { runService, runServiceFor, type ActionResult } from "./result";

export async function saveWallet(address: string, from: string | null): Promise<ActionResult> {
  return runService(() => solana.saveWallet({ address, from }));
}

/** Starts a sync and answers at once. The page asks how far it is. */
export async function syncWallet(): Promise<ActionResult> {
  return runService(() => {
    void solana.startSync();
  });
}

export async function rebuildTrades(): Promise<ActionResult<{ positions: number }>> {
  return runServiceFor(() => ({ positions: solana.rebuildAll() }));
}

export async function restoreTrades(): Promise<ActionResult<{ restored: number }>> {
  return runServiceFor(() => ({ restored: solana.restoreRemoved() }));
}

export async function importOldJournal(file: string): Promise<ActionResult> {
  return runService(() => old.importBackup(file));
}

export async function compareWithOldJournal(csv: string): Promise<ActionResult> {
  return runService(() => old.saveOldFigures(csv));
}

/** Returns the Chrome extension's token, which can only be shown this once. */
export async function linkExtension(): Promise<ActionResult<{ token: string }>> {
  return runServiceFor(() => createExtensionToken());
}
