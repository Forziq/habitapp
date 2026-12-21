// The few queue lookups the task and inbox services need, kept apart from ai-queue.ts so
// those services don't import the queue (which imports them).
import { and, eq, inArray } from "drizzle-orm";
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
