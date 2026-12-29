// The few queue lookups the task and inbox services need, kept apart from ai-queue.ts so
// those services don't import the queue (which imports them).
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { aiJobs } from "@/db/schema";
import { OPEN_STATUSES, type AiJobTarget, type AiJobType } from "@/lib/ai-queue";

const isOpen = inArray(aiJobs.status, OPEN_STATUSES);

/** Which of these targets have an open job of this type. */
export function targetsWithOpenJob(type: AiJobType, table: AiJobTarget, ids: number[]): Set<number> {
  if (ids.length === 0) return new Set();
  const rows = getDb()
    .select({ targetId: aiJobs.targetId })
    .from(aiJobs)
    .where(and(isOpen, eq(aiJobs.type, type), eq(aiJobs.targetTable, table), inArray(aiJobs.targetId, ids)))
    .all();
  return new Set(rows.map((row) => row.targetId));
}

/** When each target's open job of this type was queued. */
export function queuedJobs(type: AiJobType, table: AiJobTarget, ids: number[]): Map<number, Date> {
  if (ids.length === 0) return new Map();
  const rows = getDb()
    .select({ targetId: aiJobs.targetId, createdAt: aiJobs.createdAt })
    .from(aiJobs)
    .where(and(isOpen, eq(aiJobs.type, type), eq(aiJobs.targetTable, table), inArray(aiJobs.targetId, ids)))
    .all();
  return new Map(rows.map((row) => [row.targetId, row.createdAt]));
}

/** A review that won't come: Egor took it back, or Claude closed it and said why. */
export type StoppedReview = { by: "egor" } | { by: "claude"; reason: string };

/** The targets whose latest job of this type was stopped. A job that is open or done since then takes them off. */
export function stoppedJobs(type: AiJobType, table: AiJobTarget, ids: number[]): Map<number, StoppedReview> {
  if (ids.length === 0) return new Map();
  const rows = getDb()
    .select({ targetId: aiJobs.targetId, status: aiJobs.status, error: aiJobs.error })
    .from(aiJobs)
    .where(and(eq(aiJobs.type, type), eq(aiJobs.targetTable, table), inArray(aiJobs.targetId, ids)))
    .orderBy(asc(aiJobs.id))
    .all();
  const stopped = new Map<number, StoppedReview>();
  for (const { targetId, status, error } of rows) {
    if (status === "cancelled") stopped.set(targetId, { by: "egor" });
    else if (status === "dismissed") stopped.set(targetId, { by: "claude", reason: error ?? "No reason given." });
    else stopped.delete(targetId);
  }
  return stopped;
}

/** Closes the target's open jobs (of one type, if given), e.g. when a task is completed or an inbox item sorted by hand. */
export function dismissOpenJobs(table: AiJobTarget, targetId: number, reason: string, type?: AiJobType): void {
  getDb()
    .update(aiJobs)
    .set({ status: "dismissed", doneAt: new Date(), error: reason })
    .where(and(isOpen, eq(aiJobs.targetTable, table), eq(aiJobs.targetId, targetId), type ? eq(aiJobs.type, type) : undefined))
    .run();
}

/**
 * Queues a job again because its target has new material. One Claude has read but not finished goes
 * back to queued and keeps its claimedAt: completing it then queues a fresh one (see completeJob).
 */
export function requeueJobRow(type: AiJobType, table: AiJobTarget, targetId: number): void {
  const { changes } = getDb()
    .update(aiJobs)
    .set({ status: "queued" })
    .where(and(isOpen, eq(aiJobs.type, type), eq(aiJobs.targetTable, table), eq(aiJobs.targetId, targetId)))
    .run();
  if (changes === 0) queueJobRow(type, table, targetId);
}

/** Queues a job unless one is open already. For services the queue itself imports, such as tasks. */
export function queueJobRow(type: AiJobType, table: AiJobTarget, targetId: number): void {
  getDb().insert(aiJobs).values({ type, targetTable: table, targetId }).onConflictDoNothing().run();
}

/** Egor takes a job back, or deletes what it was for. */
export function cancelJobRow(type: AiJobType, table: AiJobTarget, targetId: number): void {
  getDb().update(aiJobs).set({ status: "cancelled", doneAt: new Date() }).where(and(isOpen, eq(aiJobs.type, type), eq(aiJobs.targetTable, table), eq(aiJobs.targetId, targetId))).run();
}
