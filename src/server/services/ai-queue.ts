// The AI queue (§7): Egor queues work with a button, Claude does it through MCP. Nothing runs by itself.
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, inboxItems, tasks, tradePlans, trades, tradingDays, type AiJob } from "@/db/schema";
import { AI_JOB_TYPES, INSTRUCTIONS, OPEN_STATUSES, PERFUME_SHELF, RESULT_HOW, TARGET_OF, TYPE_LABELS, type AiJobStatus, type AiJobType } from "@/lib/ai-queue";
import { BRAIN_WORDS, CLAUDE, type BrainKind, type DraftSource, type RecordRef } from "@/lib/brain";
import { DESTINATION_LABELS } from "@/lib/capture";
import { PATTERN_MODULES, type ClaudeModule } from "@/lib/claude-access";
import { longDate } from "@/lib/dates";
import { KIND_LABELS, PLAN_STATUS_LABELS, SIDE_LABELS, tradeName, type TradingSide } from "@/lib/trading";
import { cancelJobRow, queueJobRow } from "./ai-queue-rows";
import * as brain from "./brain";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { getInboxItem, inboxDestination, isUnsorted, sortInboxItem, taskFromItem, type InboxItemView } from "./inbox";
import { linksOf, suggestLinks } from "./links";
import { listLists, type ListItem } from "./lists";
import { practiceAround, practiceOver, type PracticeMoment } from "./practice";
import { getMoneyShot, isWaitingShot, MAX_SHOT_ENTRIES, readMoneyShot, shotDays, shotEntry, type MoneyShotView } from "./money-shots";
import { recordsLike, RECORD_MODULES, type RecordView } from "./records";
import { describePerfume, isPerfumeHere, perfumeDescription, perfumeForJob, perfumeNames, type PerfumeForJob } from "./perfume-describe";
import { adviseWear, hasWorn, wearAnswers, wearJob, wearSummary, type WearForJob } from "./perfume-wear";
import { reviewNotes, type ReviewNotes } from "./reviews";
import { designedSince, designForJob, isPageHere, pageNames, type DesignForJob } from "./media-pages";
import { batchNames, drawBatch, drawnScenes, posters, scenesForJob, type ScenesForJob } from "./media-scenes";
import { claudeModulesOff } from "./settings";
import { fillPlan, getPlan, planExists, planFacts, setPlanCoach, type PlanView } from "./trade-plans";
import { fillTrade, getTrade, setCoach, tradeExists, tradeFacts, type TradeView } from "./trading";
import { getTradingDayById, setDayCoach, type DayView } from "./trading-days";
import { coachInput, screenshotsOf, tradingDay } from "./trading-shared";
import { appendSubtasks, isOpenTask, requireTaskItem, type TaskItem } from "./tasks";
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
  /** For the reviews: the trade (with its plan), the plan or the day in full. Screenshots come as images over MCP. */
  trade: TradeView | null;
  plan: PlanView | null;
  day: DayView | null;
  /** Reviews of paper trades in a practice account: where it stood before and after. */
  practice: PracticeMoment[];
  /** For read_money: the screenshot and what is written down already. */
  shot: MoneyShotView | null;
  /** For draft_lesson: the review it's drafted from (or trade or plan above), and the lessons that came from the same record. */
  review: ReviewNotes | null;
  lessons: string[];
  /** For expand_idea and find_connections. */
  brain: BrainForJob | null;
  /** For describe_perfume. */
  perfume: PerfumeForJob | null;
  /** For wear_perfumes. */
  wear: WearForJob | null;
  /** For draw_scenes. */
  scenes: ScenesForJob | null;
  /** For design_page. Everything else about it is in get_page_design. */
  design: DesignForJob | null;
  /** For find_connections: what it's most likely to belong with. People are never here. */
  candidates: Candidate[];
};

export type Candidate = RecordRef & { title: string; detail: string };
export type BrainForJob = { id: number; kind: BrainKind; text: string; note: string; source: string | null; linked: Candidate[] };

type JobTarget = Pick<JobDetail, "task" | "item" | "trade" | "plan" | "day" | "shot" | "brain" | "perfume">;
export type JobOutcome = {
  job: AiJobView;
  /** Reviews: fields Claude sent that were left alone, because Egor had filled them in or cleared them. */
  skipped: string[];
} & JobTarget;

const NO_TARGET: JobTarget = { task: null, item: null, trade: null, plan: null, day: null, shot: null, brain: null, perfume: null };

const SUMMARY_MAX = 80;
export const MAX_SPLIT_STEPS = 20;

/** The module whose switch covers a job type, or null for jobs every module may see. */
const MODULE_OF: Record<AiJobType, ClaudeModule | null> = { split_task: "tasks", sort_inbox: null, review_trade: "trading", review_plan: "trading", review_day: "trading", read_money: "money", draft_lesson: "brain", expand_idea: "brain", find_connections: "brain", describe_perfume: "brain", wear_perfumes: "brain", draw_scenes: "brain", design_page: "brain" };

export const completeInput = z.object({
  id,
  summary: z.string().trim().max(300).optional().describe("What was done, in a line. Written for Egor."),
  subtasks: z
    .array(z.string().trim().min(1).max(200))
    .min(1)
    .max(MAX_SPLIT_STEPS)
    .optional()
    .describe("split_task: the steps, in order. They're added after the task's existing steps."),
  destination: inboxDestination.optional().describe("sort_inbox: where the item goes. task makes a task from it."),
  task: taskFromItem.optional().describe("sort_inbox with destination task: the task's title, list and date. Left out, they're read from the note."),
  personId: id.optional().describe("sort_inbox with destination person: who the note is about, from search_people."),
  brainKind: brain.brainKind.optional().describe("sort_inbox with destination brain. Left out, it's an idea."),
  lesson: brain.lessonDraft.optional().describe("draft_lesson: the lesson in one sentence, and what it rests on."),
  expansion: brain.ideaExpansion.optional().describe("expand_idea: the next steps, and tasks Egor can add one by one."),
  links: brain.suggestedLinks.optional().describe("find_connections: what it belongs with and why. [] when nothing fits."),
  perfume: perfumeDescription.optional().describe("describe_perfume: the bottle, the facts and where each is from."),
  wear: wearAnswers.optional().describe("wear_perfumes: one for every perfume in wear.perfumes. All of them are saved, or none if one is wrong."),
  scenes: drawnScenes.optional().describe("draw_scenes: one for every title. All of them are saved, or none if one is wrong."),
  ...coachInput.partial().shape,
  tradeFields: tradeFacts.optional().describe("review_trade: empty fields of the trade that a screenshot clearly shows. Anything Egor filled in is left alone."),
  planFields: planFacts.optional().describe("review_plan, or the plan in review_trade: empty fields that a screenshot clearly shows."),
  entries: z.array(shotEntry).max(MAX_SHOT_ENTRIES).optional().describe("read_money: the payments that aren't written down yet. [] when there are none. All of them are saved, or none if one is wrong."),
});
export type CompleteInput = z.input<typeof completeInput>;

const REVIEW = { wentWrong: true, didWell: true, nextTime: true, headline: false, couldntRead: false } as const;
/** What each type's result has. true: it can't do without. */
const RESULT_FIELDS: Record<AiJobType, Partial<Record<Exclude<keyof typeof completeInput.shape, "id" | "summary">, boolean>>> = {
  split_task: { subtasks: true },
  sort_inbox: { destination: true, task: false, personId: false, brainKind: false },
  review_trade: { ...REVIEW, tradeFields: false, planFields: false },
  review_plan: { ...REVIEW, planFields: false },
  review_day: REVIEW,
  read_money: { entries: true },
  draft_lesson: { lesson: true },
  expand_idea: { expansion: true },
  find_connections: { links: true },
  describe_perfume: { perfume: true },
  wear_perfumes: { wear: true },
  draw_scenes: { scenes: true },
  design_page: {},
};

/** The shape of a type's result. null: there is only a summary. */
export function resultSchema(type: AiJobType): z.ZodObject | null {
  const fields = Object.entries(RESULT_FIELDS[type]) as [keyof typeof completeInput.shape, boolean][];
  if (fields.length === 0) return null;
  return z.object(
    Object.fromEntries(
      fields.map(([name, needed]) => {
        const field = completeInput.shape[name];
        return [name, needed && field instanceof z.ZodOptional ? field.unwrap().describe(field.description ?? "") : field];
      }),
    ),
  );
}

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
  if (TARGET_OF[type] === "trade_plans" && !planExists(targetId)) throw notFound("Unknown planned trade.");
  if (TARGET_OF[type] === "trading_days") getTradingDayById(targetId);
  if (TARGET_OF[type] === "money_shots" && !isWaitingShot(targetId)) throw notFound("Unknown screenshot, or it's been read.");
  if (type === "draft_lesson" && !brain.isWaitingDraft(targetId)) throw notFound("Unknown draft, or it's written.");
  if (type === "expand_idea" && !brain.canExpand(targetId)) throw notFound("Unknown idea.");
  if (type === "find_connections" && !brain.isInBrain(targetId)) throw notFound("That isn't in Brain.");
  if (TARGET_OF[type] === "perfumes" && !isPerfumeHere(targetId)) throw notFound("Unknown perfume.");
  if (type === "wear_perfumes" && (targetId !== PERFUME_SHELF || !hasWorn())) throw notFound("Nothing is on Own it or To try.");
  if (type === "draw_scenes" && scenesForJob(targetId).titles.length === 0) throw notFound("Nothing is left to draw in that batch.");
  if (TARGET_OF[type] === "media_pages" && !isPageHere(targetId)) throw notFound("Unknown page.");
  const existing = openJob(type, targetId);
  if (existing) return toView(existing);
  return toView(getDb().insert(aiJobs).values({ type, targetTable: TARGET_OF[type], targetId }).returning().get());
}

/** Inbox → Queue for Claude: one sort_inbox job per item. */
export function queueInboxSort(itemIds: number[]): AiJobView[] {
  if (itemIds.length === 0) throw invalid("Pick something to sort.");
  return getDb().transaction(() => itemIds.map((itemId) => enqueueJob("sort_inbox", itemId)));
}

/** "Draft a lesson" on a trade, a planned trade or a review: an empty draft for Claude to write. */
export function queueLesson(source: DraftSource): AiJobView {
  return getDb().transaction(() => enqueueJob("draft_lesson", brain.startDraft(source)));
}

export function cancelLesson(source: DraftSource): void {
  const draft = brain.lessonDraftOf(source);
  if (!draft) return;
  cancelJob("draft_lesson", draft.id);
  brain.dropDraft(source);
}

/** Egor takes back a queued job, e.g. Queued · Cancel on a task or a review. It can be queued again. */
export function cancelJob(type: AiJobType, targetId: number): void {
  cancelJobRow(type, TARGET_OF[type], targetId);
}

export function jobModule(jobId: number): ClaudeModule | null {
  const row = getDb().select().from(aiJobs).where(eq(aiJobs.id, jobId)).get();
  return row ? moduleOf(row, claudeModulesOff()) : null;
}

/** A lesson drafted from a trade needs both switches, so the one that is off answers for it. */
function moduleOf({ type, targetId }: Pick<AiJob, "type" | "targetId">, off: readonly ClaudeModule[]): ClaudeModule | null {
  const source = type === "draft_lesson" && off.includes("trading") ? brain.draftSource(targetId)?.type : undefined;
  return source === "trade" || source === "plan" ? "trading" : MODULE_OF[type];
}

/**
 * While Claude reviews something, what it reads off the screenshots goes through complete_ai_job, which
 * can't overwrite Egor's words. The update tools can, so they're closed to Claude until the review ends.
 */
export function requireNotInReview(type: "review_trade" | "review_plan" | "review_day", targetId: number | null | undefined): void {
  if (!targetId) return;
  const job = getDb()
    .select({ id: aiJobs.id })
    .from(aiJobs)
    .where(and(isOpen, isNotNull(aiJobs.claimedAt), eq(aiJobs.type, type), eq(aiJobs.targetId, targetId)))
    .get();
  if (job) {
    throw new ServiceError("conflict", `Its review (job ${job.id}) is under way. Send what the screenshots show with complete_ai_job. If Egor asked for this change himself, finish or dismiss that job first.`);
  }
}

export function requireDayNotInReview(date: string | undefined, side: TradingSide): void {
  requireNotInReview("review_day", getDb().select({ id: tradingDays.id }).from(tradingDays).where(and(eq(tradingDays.date, date ?? tradingDay(new Date())), eq(tradingDays.side, side))).get()?.id);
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
  const rows = types.length === 0 ? [] : db.select().from(aiJobs).where(and(isOpen, inArray(aiJobs.type, types))).orderBy(asc(aiJobs.id)).all().filter((row) => {
    const owner = moduleOf(row, modulesOff);
    return owner === null || !modulesOff.includes(owner);
  });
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
      .map((row) => [row.id, `${tradeName(row, "Trade")} · ${longDate(tradingDay(row.entryAt))}${row.kind === "live" ? "" : ` · ${KIND_LABELS[row.kind].toLowerCase()}`}`]),
  );
  const planNames = new Map(
    db
      .select()
      .from(tradePlans)
      .where(inArray(tradePlans.id, rows.filter((r) => r.targetTable === "trade_plans").map((r) => r.targetId)))
      .all()
      .map((row) => [row.id, `${tradeName(row, "Planned trade")} · ${longDate(row.day)} · ${PLAN_STATUS_LABELS[row.status].toLowerCase()}`]),
  );
  const dayNames = new Map(
    db
      .select({ id: tradingDays.id, date: tradingDays.date, side: tradingDays.side })
      .from(tradingDays)
      .where(inArray(tradingDays.id, rows.filter((r) => r.targetTable === "trading_days").map((r) => r.targetId)))
      .all()
      .map((row) => [row.id, `${longDate(row.date)}${row.side === "solana" ? ` · ${SIDE_LABELS.solana}` : ""}`]),
  );
  const shotNames = new Map([...shotDays(rows.filter((r) => r.targetTable === "money_shots").map((r) => r.targetId))].map(([shotId, day]) => [shotId, `From ${longDate(day)}`]));
  const names = { tasks: titles, inbox_items: notes, trades: tradeNames, trade_plans: planNames, trading_days: dayNames, money_shots: shotNames, brain_items: brain.brainNames(rows.filter((r) => r.targetTable === "brain_items").map((r) => r.targetId)), perfumes: perfumeNames(rows.filter((r) => r.targetTable === "perfumes").map((r) => r.targetId)), perfume_shelf: new Map(rows.some((r) => r.targetTable === "perfume_shelf") ? [[PERFUME_SHELF, wearSummary()]] : []), media_scene_batches: batchNames(rows.filter((r) => r.targetTable === "media_scene_batches").map((r) => r.targetId)), media_pages: pageNames(rows.filter((r) => r.targetTable === "media_pages").map((r) => r.targetId)) };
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
  if (requireJob(jobId).status === "queued") getDb().update(aiJobs).set({ status: "claimed", claimedAt: new Date() }).where(eq(aiJobs.id, jobId)).run();
  const row = requireJob(jobId);
  const day = row.targetTable === "trading_days" ? getTradingDayById(row.targetId) : null;
  const source = row.type === "draft_lesson" ? brain.draftSource(row.targetId) : null;
  const tradeId = row.targetTable === "trades" ? row.targetId : source?.type === "trade" ? source.id : null;
  const planId = row.targetTable === "trade_plans" ? row.targetId : source?.type === "plan" ? source.id : null;
  const own = row.type === "expand_idea" || row.type === "find_connections" ? brainForJob(row.targetId) : null;
  return {
    job: toView(row),
    instructions: resultSchema(row.type) ? `${INSTRUCTIONS[row.type]} ${RESULT_HOW}` : INSTRUCTIONS[row.type],
    task: row.targetTable === "tasks" ? requireTaskItem(row.targetId) : null,
    item: row.targetTable === "inbox_items" ? getInboxItem(row.targetId) : null,
    lists: row.type === "sort_inbox" ? listLists() : null,
    trade: tradeId === null ? null : getTrade(tradeId),
    plan: planId === null ? null : getPlan(planId),
    day,
    practice: row.targetTable === "trades" ? [practiceAround(row.targetId)].filter((one) => one !== null) : day ? practiceOver(day.trades.map((trade) => trade.id)) : [],
    shot: row.targetTable === "money_shots" ? getMoneyShot(row.targetId) : null,
    review: source?.type === "review" ? withoutOff(reviewNotes(source.id)) : null,
    lessons: source && source.type !== "capture" ? linksOf({ type: source.type, id: source.id }).filter(({ record, suggested }) => record.type === "brain" && !suggested).map(({ record }) => record.title) : [],
    brain: own,
    perfume: row.targetTable === "perfumes" ? perfumeForJob(row.targetId) : null,
    wear: row.type === "wear_perfumes" ? wearJob() : null,
    scenes: row.type === "draw_scenes" ? scenesForJob(row.targetId) : null,
    design: row.type === "design_page" ? designForJob(row.targetId) : null,
    candidates: own && row.type === "find_connections" ? candidatesFor(own) : [],
  };
}

/** The open job on a target. For the demo's data, which knows the target and not the job. */
export function requireOpenJob(type: AiJobType, targetId: number): AiJobView {
  const job = openJob(type, targetId);
  if (!job) throw new ServiceError("conflict", "That isn’t queued any more.");
  return toView(job);
}

/** Whether Claude may see a record of this type. */
const mayShow = (type: RecordRef["type"], off: readonly ClaudeModule[]) => {
  const owner = RECORD_MODULES[type];
  return owner === null || !off.includes(owner);
};
const toCandidate = ({ type, id: recordId, title, detail }: RecordView): Candidate => ({ type, id: recordId, title, detail });

function withoutOff({ patterns, ...review }: ReviewNotes): ReviewNotes {
  const off = claudeModulesOff();
  return { ...review, patterns: patterns.filter(({ kind }) => !PATTERN_MODULES[kind].some((module) => off.includes(module))) };
}

/** An item as a job shows it, without what is switched off for Claude. */
function brainForJob(itemId: number): BrainForJob {
  const { kind, text, note, source, links } = brain.getBrainItem(itemId);
  const off = claudeModulesOff();
  const linked = links.filter(({ record, suggested }) => !suggested && mayShow(record.type, off));
  // What it came from is only named when its record may be.
  const hidden = source !== null && links.some(({ id: linkId, record }) => linkId === null && !mayShow(record.type, off));
  return { id: itemId, kind, text, note, source: hidden ? null : source?.title || null, linked: linked.map(({ record }) => toCandidate(record)) };
}

const CLOSEST = 12;
const LATEST = 8;

/** The closest of Brain by its words, then the latest goals, habits, trades, reviews and titles. */
function candidatesFor({ id: itemId, text, note, linked }: BrainForJob): Candidate[] {
  const off = claudeModulesOff();
  const taken = new Set([`brain:${itemId}`, ...linked.map((one) => `${one.type}:${one.id}`)]);
  const close = brain.searchBrain([text, ...(note ? [note.slice(0, 200)] : [])], CLOSEST).map((row) => ({ type: "brain" as const, id: row.id, title: row.text, detail: BRAIN_WORDS[row.kind].one }));
  const latest = recordsLike((["brain", "goal", "habit", "task", "trade", "review", "media"] as const).filter((type) => mayShow(type, off)), "", LATEST).map(toCandidate);
  return [...close, ...latest].filter((one, index, all) => !taken.has(`${one.type}:${one.id}`) && all.findIndex((other) => other.type === one.type && other.id === one.id) === index);
}

/** The photo, screenshots or posters that go with a job, in the order the instructions give. */
export function jobImages({ task, item, trade, plan, day, shot, scenes }: Omit<JobTarget, "brain" | "perfume"> & { scenes: { titles: { id: number; title: string }[] } | null }): (string | { key: string; caption: string })[] {
  if (scenes) return posters(scenes.titles);
  const shots = [trade?.screenshots, trade?.plan?.screenshots, plan?.screenshots, day?.session.screenshots, day?.wrapUp?.screenshots];
  return [...(task?.images.map((image) => image.key) ?? []), ...(item?.photo ? [item.photo.key] : []), ...(shot?.photo ? [shot.photo.key] : []), ...shots.flatMap((group) => group?.map((shot) => shot.key) ?? [])];
}

function finish(jobId: number, result: string): AiJobView {
  return toView(getDb().update(aiJobs).set({ status: "done", doneAt: new Date(), result }).where(eq(aiJobs.id, jobId)).returning().get());
}

/** Egor added something after Claude read it: what is done now hasn't seen that. */
function queueAgainIfChanged({ type, targetTable, targetId, status, claimedAt }: AiJob): void {
  if (status === "queued" && claimedAt !== null) queueJobRow(type, targetTable, targetId);
}

/** Fills the empty fields a review sent and returns the ones left alone, e.g. "tradeFields.size". */
function fillFields(job: AiJob, { tradeFields, planFields }: Pick<z.output<typeof completeInput>, "tradeFields" | "planFields">): string[] {
  if (!tradeFields && !planFields) return [];
  const trade = job.type === "review_trade" ? getTrade(job.targetId) : null;
  const planId = job.type === "review_plan" ? job.targetId : (trade?.plan?.id ?? null);
  if (tradeFields && !trade) throw invalid("tradeFields are for a review_trade job.");
  if (planFields && !planId) throw invalid(trade ? "This trade has no plan to fill in." : "There's nothing to fill in on a day.");
  const shots = (trade?.screenshots.length ?? 0) + (planId ? screenshotsOf({ planId }).length : 0);
  if (shots === 0) throw invalid("There's no screenshot to read fields from.");
  return [
    ...(tradeFields ? fillTrade(job.targetId, tradeFields).map((field) => `tradeFields.${field}`) : []),
    ...(planFields && planId ? fillPlan(planId, planFields).map((field) => `planFields.${field}`) : []),
  ];
}

/** Writes Claude's result to the target and closes the job, all or nothing. */
export function completeJob(input: CompleteInput): JobOutcome {
  return completeParsedJob(parseInput(completeInput, input));
}

/** For callers that have parsed the input already: a review's fields hold dates and minor units by then. */
export function completeParsedJob({ id: jobId, summary, subtasks, destination, task, personId, brainKind, lesson, expansion, links, perfume, wear, scenes, tradeFields, planFields, entries, ...parts }: z.output<typeof completeInput>): JobOutcome {
  return getDb().transaction(() => {
    const job = requireOpen(jobId);
    switch (job.type) {
      case "split_task": {
        if (!subtasks) throw invalid("A split_task job needs subtasks.");
        const done = appendSubtasks(job.targetId, subtasks);
        const steps = subtasks.length === 1 ? "1 step" : `${subtasks.length} steps`;
        return { ...NO_TARGET, job: finish(jobId, summary ?? `Added ${steps}.`), skipped: [], task: done };
      }
      case "sort_inbox": {
        if (!destination) throw invalid("A sort_inbox job needs a destination.");
        const sorted = sortInboxItem(job.targetId, destination, task ?? {}, "queue", personId, brainKind);
        const where = sorted.task ? `task “${sorted.task.title}”` : DESTINATION_LABELS[destination].toLowerCase();
        return { ...NO_TARGET, job: finish(jobId, summary ?? `Sorted to ${where}.`), skipped: [], task: sorted.task, item: sorted.item };
      }
      case "draft_lesson": {
        if (!lesson) throw invalid("A draft_lesson job needs lesson.");
        brain.writeDraft(job.targetId, lesson, CLAUDE);
        return { ...NO_TARGET, job: finish(jobId, summary ?? "Drafted a lesson."), skipped: [] };
      }
      case "expand_idea": {
        if (!expansion) throw invalid("An expand_idea job needs expansion.");
        brain.setExpansion(job.targetId, expansion, CLAUDE);
        return { ...NO_TARGET, job: finish(jobId, summary ?? "Expanded the idea."), skipped: [], brain: brainForJob(job.targetId) };
      }
      case "find_connections": {
        if (!links) throw invalid("A find_connections job needs links: [] when nothing fits.");
        const added = suggestLinks({ type: "brain", id: job.targetId }, links, CLAUDE);
        const count = added === 0 ? "Found nothing new to link." : `Suggested ${added === 1 ? "1 link" : `${added} links`}.`;
        return { ...NO_TARGET, job: finish(jobId, summary ?? count), skipped: [], brain: brainForJob(job.targetId) };
      }
      case "describe_perfume": {
        if (!perfume) throw invalid("A describe_perfume job needs perfume.");
        const { filled, asked } = describePerfume(job.targetId, perfume);
        const things = (n: number) => (n === 1 ? "1 thing" : `${n} things`);
        const did = [filled.length > 0 && `Filled in ${things(filled.length)}`, asked.length > 0 && `${things(asked.length)} to look at`].filter(Boolean).join(", ");
        return { ...NO_TARGET, job: finish(jobId, summary ?? `${did || "Nothing new"}.`), skipped: [], perfume: perfumeForJob(job.targetId) };
      }
      case "wear_perfumes": {
        if (!wear) throw invalid("A wear_perfumes job needs wear, one for every perfume.");
        const { advised, asked } = adviseWear(wear);
        const said = `Said when to wear ${advised === 1 ? "1 perfume" : `${advised} perfumes`}`;
        const wearDone = finish(jobId, summary ?? `${said}${asked > 0 ? `, with ${asked === 1 ? "1 question" : `${asked} questions`} for you` : ""}.`);
        queueAgainIfChanged(job);
        return { ...NO_TARGET, job: wearDone, skipped: [] };
      }
      case "draw_scenes": {
        if (!scenes) throw invalid("A draw_scenes job needs scenes, one for every title.");
        const drew = drawBatch(job.targetId, scenes);
        return { ...NO_TARGET, job: finish(jobId, summary ?? drew), skipped: [] };
      }
      case "design_page": {
        if (!designedSince(job.targetId, job.createdAt)) throw invalid("No design was saved for this page yet. Save one with save_page_design, then complete the job with a summary.");
        return { ...NO_TARGET, job: finish(jobId, summary ?? "Designed the page."), skipped: [] };
      }
      case "read_money": {
        if (!entries) throw invalid("A read_money job needs entries: [] when the screenshot shows nothing new.");
        readMoneyShot(job.targetId, entries);
        const count = entries.length === 0 ? "Nothing new." : `Added ${entries.length === 1 ? "1 entry" : `${entries.length} entries`}.`;
        return { ...NO_TARGET, job: finish(jobId, summary ?? count), skipped: [], shot: getMoneyShot(job.targetId) };
      }
      case "review_trade":
      case "review_plan":
      case "review_day": {
        const { wentWrong, didWell, nextTime, headline, couldntRead } = parts;
        if (!wentWrong || !didWell || !nextTime) throw invalid("A review needs wentWrong, didWell and nextTime.");
        const skipped = fillFields(job, { tradeFields, planFields });
        const review = { wentWrong, didWell, nextTime, headline, couldntRead };
        if (job.type === "review_trade") setCoach(job.targetId, review);
        else if (job.type === "review_plan") setPlanCoach(job.targetId, review);
        else setDayCoach(job.targetId, review);
        const reviewJob = finish(jobId, summary ?? "Reviewed.");
        queueAgainIfChanged(job);
        return {
          ...NO_TARGET,
          job: reviewJob,
          skipped,
          trade: job.type === "review_trade" ? getTrade(job.targetId) : null,
          plan: job.type === "review_plan" ? getPlan(job.targetId) : null,
          day: job.type === "review_day" ? getTradingDayById(job.targetId) : null,
        };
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
