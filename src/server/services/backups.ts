// Looks whether last night's backup is in storage (lib/backups.ts). The server makes them by itself, so without this nobody
// would notice that they had stopped.
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings, type Settings } from "@/db/schema";
import { BACKUP_CHECK_TIME, backupIsLate, type BackupCheck } from "@/lib/backups";
import { appDayInstant, dayFor } from "@/lib/day";
import { containerUrl, storageHeaders } from "@/server/azure-storage";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";

const RETRY_MS = 3_600_000;
const TIMEOUT_MS = 10_000;

const shared = globalThis as unknown as { backupTriedAt?: number };

/** null: it has never been able to look, or there are no backups here to look at. */
export function backupCheck({ backupAt, backupCheckedAt }: Pick<Settings, "backupAt" | "backupCheckedAt">): BackupCheck | null {
  return backupCheckedAt && !env.demo ? { newestAt: backupAt, checkedAt: backupCheckedAt } : null;
}

async function newestBackup(account: string): Promise<Date | null> {
  const response = await fetch(`${containerUrl(account, "backups")}?restype=container&comp=list&prefix=app-`, { headers: await storageHeaders(), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Listing the backups failed: ${response.status}`);
  const files = [...(await response.text()).matchAll(/<Blob>.*?<\/Blob>/gs)].map(([file]) => ({
    at: Date.parse(/<Last-Modified>(.*?)<\/Last-Modified>/.exec(file)?.[1] ?? ""),
    bytes: Number(/<Content-Length>(\d+)<\/Content-Length>/.exec(file)?.[1]),
  }));
  const made = files.filter(({ at, bytes }) => at > 0 && bytes > 0).map(({ at }) => at);
  return made.length > 0 ? new Date(Math.max(...made)) : null;
}

/** Once a day from 09:00, and every hour while a backup is missing or the storage can't be reached. */
export async function refreshBackupCheck(now = new Date()): Promise<void> {
  const account = env.backupAccount;
  const row = getDb().select().from(settings).get();
  if (!account || env.demo || !row) return;
  if (shared.backupTriedAt && now.getTime() - shared.backupTriedAt < RETRY_MS) return;
  const last = backupCheck(row);
  const from = appDayInstant(dayFor(now, row.dayEndHour), BACKUP_CHECK_TIME, row.dayEndHour);
  const due = last === null || backupIsLate(last) || (now >= from && last.checkedAt < from);
  if (!due) return;
  shared.backupTriedAt = now.getTime();
  try {
    const backupAt = await newestBackup(account);
    getDb().update(settings).set({ backupAt, backupCheckedAt: now }).where(eq(settings.userId, row.userId)).run();
  } catch (error) {
    reportError("[backups] looking for the newest one failed", error);
  }
}
