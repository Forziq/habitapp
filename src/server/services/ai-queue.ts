// The AI queue (§7): Egor queues work with a button, Claude does it through MCP. Nothing runs by itself.
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, inboxItems, tasks, trades, type AiJob } from "@/db/schema";
import { AI_JOB_TYPES, INSTRUCTIONS, OPEN_STATUSES, TARGET_OF, TYPE_LABELS, type AiJobStatus, type AiJobType } from "@/lib/ai-queue";
import { DESTINATION_LABELS } from "@/lib/capture";
import type { ClaudeModule } from "@/lib/claude-access";
import { longDate } from "@/lib/dates";
import { KIND_LABELS } from "@/lib/trading";
import { ENERGY_LEVELS } from "@/lib/energy";
import { queueJobRow } from "./ai-queue-rows";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { getInboxItem, inboxDestination, isUnsorted, sortInboxItem, taskFromItem, type InboxItemView } from "./inbox";
import { listLists, type ListItem } from "./lists";
import { getTrade, reviewInput, setReview, tradeExists, tradingDay, type TradeView } from "./trading";
import { appendSubtasks, isOpenTask, requireTaskItem, setEnergy, type TaskItem } from "./tasks";
import { id } from "./validation";

export type AiJobView = {
  id: number;
  type: AiJobType;
  targetTable: AiJob["targetTable"];
  targetId: number;
  status: AiJobStatus;
  createdAt: string;
  claimedAt: string | null;
  doneAt: string | null;
  result: string | null;
  error: string | null;
};

/** A compact row for the queue: no whole records (§1.7). */
export type QueueRow = { id: number; targetId: number; status: AiJobStatus; summary: string };
export type Queue = {
  total: number;
  counts: Record<AiJobType, number>;
  groups: { type: AiJobType; label: string; jobs: QueueRow[] }[];
};

/** The job with everything needed to do it. */
export type JobDetail = {
  job: AiJobView;
  instructions: string;
  task: TaskItem | null;
  item: InboxItemView | null;
  /** For sort_inbox: lists the task can go to. */
  lists: ListItem[] | null;
  /** For review_trade: the trade in full. Its screenshots come as images over MCP. */
  trade: TradeView | null;
};

export type JobOutcome = { job: AiJobView; task: TaskItem | null; item: InboxItemView | null; trade: TradeView | null };

const SUMMARY_MAX = 80;
const MAX_SPLIT_STEPS = 20;

/** The module whose switch covers a job type, or null for jobs every module may see. */
const MODULE_OF: Record<AiJobType, ClaudeModule | null> = { split_task: "tasks", tag_energy: "tasks", sort_inbox: null, review_trade: "trading" };

export const completeInput = z.object({
  id,
  summary: z.string().trim().max(300).optional().describe("What was done, in a line. Written for Egor."),
  subtasks: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(MAX_SPLIT_STEPS)
    .optional()
    .describe("split_task: the steps, in order. They're added after the task's existing steps."),
  energy: z.enum(ENERGY_LEVELS).optional().describe("tag_energy: how much energy the task takes."),
  destination: inboxDestination.optional().describe("sort_inbox: where the item goes. task makes a task from it."),
  task: taskFromItem.optional().describe("sort_inbox with destination task: the task's title, list and date. Left out, they're read from the note."),
  ...reviewInput.shape,
});
export type CompleteInput = z.input<typeof completeInput>;

function toView({ createdAt, claimedAt, doneAt, ...rest }: AiJob): AiJobView {
  return {
    ...rest,
    createdAt: createdAt.toISOString(),
    claimedAt: claimedAt?.toISOString() ?? null,
    doneAt: doneAt?.toISOString() ?? null,
  };
}

const isOpen = inArray(aiJobs.status, OPEN_STATUSES);

function requireJob(jobId: number): AiJob {
  const row = getDb().select().from(aiJobs).where(eq(aiJobs.id, jobId)).get();
  if (!row) throw notFound("Unknown job.");
  return row;
}

function requireOpen(jobId: number): AiJob {
  const row = requireJob(jobId);
  if (!(OPEN_STATUSES as readonly string[]).includes(row.status)) {
    throw new ServiceError("conflict", `This job is ${row.status} already.`);
  }
  return row;
}

function openJob(type: AiJobType, targetId: number): AiJob | undefined {
  return getDb()
    .select()
    .from(aiJobs)
    .where(and(isOpen, eq(aiJobs.type, type), eq(aiJobs.targetTable, TARGET_OF[type]), eq(aiJobs.targetId, targetId)))
    .get();
}

/** Queues a job. One open job per type and target: queueing it again returns the open one. */
export function enqueueJob(type: AiJobType, targetId: number): AiJobView {
  parseInput(z.enum(AI_JOB_TYPES), type);
  if (TARGET_OF[type] === "tasks" && !isOpenTask(targetId)) throw notFound("Unknown task, or it's done.");
  if (TARGET_OF[type] === "inbox_items" && !isUnsorted(targetId)) throw notFound("Unknown inbox item, or it's sorted.");
  if (TARGET_OF[type] === "trades" && !tradeExists(targetId)) throw notFound("Unknown trade.");
  const existing = openJob(type, targetId);
  if (existing) return toView(existing);
  return toView(getDb().insert(aiJobs).values({ type, targetTable: TARGET_OF[type], targetId }).returning().get());
}

/** Inbox → Queue for Claude: one sort_inbox job per item. */
export function queueInboxSort(itemIds: number[]): AiJobView[] {
  if (itemIds.length === 0) throw invalid("Pick something to sort.");
  return getDb().transaction(() => itemIds.map((itemId) => enqueueJob("sort_inbox", itemId)));
}

/** Egor takes back a queued job, e.g. Queued · Cancel on a task. */
export function cancelJob(type: AiJobType, targetId: number): void {
  const job = openJob(type, targetId);
  if (!job) return;
  getDb().update(aiJobs).set({ status: "dismissed", doneAt: new Date(), error: "Cancelled in the app." }).where(eq(aiJobs.id, job.id)).run();
}

export function jobModule(jobId: number): ClaudeModule | null {
  const row = getDb().select({ type: aiJobs.type }).from(aiJobs).where(eq(aiJobs.id, jobId)).get();
  return row ? MODULE_OF[row.type] : null;
}

function oneLine(text: string): string {
  const line = text.split("\n")[0].trim();
  return line.length <= SUMMARY_MAX ? line : `${line.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}

/** Open jobs, oldest first, grouped by type. Jobs of switched-off modules are left out. */
export function listQueue(modulesOff: readonly ClaudeModule[] = []): Queue {
  const types = AI_JOB_TYPES.filter((type) => {
    const owner = MODULE_OF[type];
    return owner === null || !modulesOff.includes(owner);
  });
  const db = getDb();
  const rows = types.length === 0 ? [] : db.select().from(aiJobs).where(and(isOpen, inArray(aiJobs.type, types))).orderBy(asc(aiJobs.id)).all();
  const titles = new Map(
    db
      .select({ id: tasks.id, title: tasks.title })
      .from(tasks)
      .where(inArray(tasks.id, rows.filter((r) => r.targetTable === "tasks").map((r) => r.targetId)))
      .all()
      .map((row) => [row.id, row.title]),
  );
  const notes = new Map(
    db
      .select({ id: inboxItems.id, text: inboxItems.text })
      .from(inboxItems)
      .where(inArray(inboxItems.id, rows.filter((r) => r.targetTable === "inbox_items").map((r) => r.targetId)))
      .all()
      .map((row) => [row.id, row.text]),
  );
  const tradeNames = new Map(
    db
      .select({ id: trades.id, kind: trades.kind, instrument: trades.instrument, direction: trades.direction, entryAt: trades.entryAt })
      .from(trades)
      .where(inArray(trades.id, rows.filter((r) => r.targetTable === "trades").map((r) => r.targetId)))
      .all()
      .map((row) => [row.id, `${row.instrument} ${row.direction} · ${longDate(tradingDay(row.entryAt))}${row.kind === "live" ? "" : ` · ${KIND_LABELS[row.kind].toLowerCase()}`}`]),
  );
  const names = { tasks: titles, inbox_items: notes, trades: tradeNames };
  const summaryOf = (row: AiJob) => oneLine(names[row.targetTable].get(row.targetId) ?? "");
  const counts = Object.fromEntries(AI_JOB_TYPES.map((type) => [type, 0])) as Record<AiJobType, number>;
  for (const row of rows) counts[row.type] += 1;
  return {
    total: rows.length,
    counts,
    groups: types
      .filter((type) => counts[type] > 0)
      .map((type) => ({
        type,
        label: TYPE_LABELS[type],
        jobs: rows.filter((row) => row.type === type).map((row) => ({ id: row.id, targetId: row.targetId, status: row.status, summary: summaryOf(row) })),
      })),
  };
}

/** The job and its target in full. Reading a queued job claims it. */
export function getJob(jobId: number): JobDetail {
  let row = requireJob(jobId);
  if (row.status === "queued") {
    row = getDb().update(aiJobs).set({ status: "claimed", claimedAt: new Date() }).where(eq(aiJobs.id, jobId)).returning().get();
  }
  return {
    job: toView(row),
    instructions: INSTRUCTIONS[row.type],
    task: row.targetTable === "tasks" ? requireTaskItem(row.targetId) : null,
    item: row.targetTable === "inbox_items" ? getInboxItem(row.targetId) : null,
    lists: row.type === "sort_inbox" ? listLists() : null,
    trade: row.targetTable === "trades" ? getTrade(row.targetId) : null,
  };
}

function reviewSummary({ claude }: TradeView): string {
  const flags = claude?.flags.length ?? 0;
  return flags ? `Reviewed, ${flags} ${flags === 1 ? "flag" : "flags"}.` : "Reviewed.";
}

function finish(jobId: number, result: string): AiJobView {
  return toView(getDb().update(aiJobs).set({ status: "done", doneAt: new Date(), result }).where(eq(aiJobs.id, jobId)).returning().get());
}

/** Writes Claude's result to the target and closes the job, all or nothing. */
export function completeJob(input: CompleteInput): JobOutcome {
  const { id: jobId, summary, subtasks, energy, destination, task, ...review } = parseInput(completeInput, input);
  return getDb().transaction(() => {
    const job = requireOpen(jobId);
    switch (job.type) {
      case "split_task": {
        if (!subtasks) throw invalid("A split_task job needs subtasks.");
        const done = appendSubtasks(job.targetId, subtasks);
        const steps = subtasks.length === 1 ? "1 step" : `${subtasks.length} steps`;
        return { job: finish(jobId, summary ?? `Added ${steps}.`), task: done, item: null, trade: null };
      }
      case "tag_energy": {
        if (!energy) throw invalid("A tag_energy job needs energy.");
        const done = setEnergy(job.targetId, energy);
        return { job: finish(jobId, summary ?? `Energy: ${energy}.`), task: done, item: null, trade: null };
      }
      case "sort_inbox": {
        if (!destination) throw invalid("A sort_inbox job needs a destination.");
        const sorted = sortInboxItem(job.targetId, destination, task ?? {}, "queue");
        const where = sorted.task ? `task “${sorted.task.title}”` : DESTINATION_LABELS[destination].toLowerCase();
        return { job: finish(jobId, summary ?? `Sorted to ${where}.`), task: sorted.task, item: sorted.item, trade: null };
      }
      case "review_trade": {
        const reviewed = setReview(job.targetId, review);
        const reviewJob = finish(jobId, summary ?? reviewSummary(reviewed));
        // Egor added a screenshot or comment after Claude read the trade: this review hasn't seen it.
        if (job.status === "queued" && job.claimedAt !== null) queueJobRow(job.type, job.targetTable, job.targetId);
        return { job: reviewJob, task: null, item: null, trade: getTrade(job.targetId) };
      }
    }
  });
}

/** Claude can't or shouldn't do it: the job closes with the reason, the target is left as it was. */
export function dismissJob(jobId: number, reason?: string): AiJobView {
  requireOpen(jobId);
  return toView(
    getDb()
      .update(aiJobs)
      .set({ status: "dismissed", doneAt: new Date(), error: reason?.trim() || "Dismissed by Claude." })
      .where(eq(aiJobs.id, jobId))
      .returning()
      .get(),
  );
}
