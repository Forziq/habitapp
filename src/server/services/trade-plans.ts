// Planned trades: what Egor meant to take, whether or not he did. For journaling only. Nothing
// here is read by the stats, the P&L or the day's trade count.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { setups, tradeComments, tradePlans, tradeScreenshots, trades, type TradePlan } from "@/db/schema";
import { addDays } from "@/lib/day";
import { fillable, fromScreenshot, markFilled, marksAfterEdit } from "@/lib/field-marks";
import {
  isMissedPlan,
  isOpenPlan,
  LOGGED_SOURCES,
  OPEN_PLAN_STATUSES,
  PLAN_KINDS,
  PLAN_STATUSES,
  type CoachReview,
  type Direction,
  type PlanKind,
  type PlanStatus,
  type PriceAfter,
  type ReviewOrigin,
  type TradeKind,
} from "@/lib/trading";
import { dismissOpenJobs, requeueJobRow, targetsWithOpenJob, type StoppedReview } from "./ai-queue-rows";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import {
  attachImages,
  coachReview,
  reviewState,
  commentsOf,
  commentText,
  dayChanged,
  FACTS,
  idByName,
  requirePastDay,
  screenshotCounts,
  screenshotsOf,
  setupById,
  setupIdFor,
  TEXT_MAX,
  tradingDay,
  writeTrade,
  type CoachInput,
  type Comment,
  type Named,
  type NewImage,
  type Screenshot,
} from "./trading-shared";
import { accountFor, requireKind } from "./practice";
import { currentTradingMode } from "./settings";
import { calendarDate, defined, id } from "./validation";

const words = z.string().trim().max(TEXT_MAX).transform((text) => text || null).nullable();

const planShape = {
  day: calendarDate.describe("The day it was planned for. Not in the future. Default: today."),
  kind: z.enum(PLAN_KINDS).describe("live: real money. paper: a demo account. Default: the mode the Trading tab is in (get_settings, tradingMode)."),
  source: z.enum(LOGGED_SOURCES).describe("Default: futures."),
  accountId: id.nullable().describe("The account its trade would be in. Left out, a new paper plan goes to the practice account he is playing now; null: none."),
  instrument: FACTS.plan.instrument.nullable(),
  direction: FACTS.plan.direction.nullable(),
  entryPrice: FACTS.plan.entryPrice.nullable(),
  stopPrice: FACTS.plan.stopPrice.nullable(),
  targetPrice: FACTS.plan.targetPrice.nullable(),
  size: FACTS.plan.size.nullable(),
  setup: FACTS.plan.setup.nullable().describe("The setup's name; a new name adds it."),
  belief: words.describe("Why Egor believes in this trade, in his words. Never write it for him."),
  cancelIf: words.describe("What would cancel the idea, in his words."),
  status: z.enum(PLAN_STATUSES).describe("watching, order_placed, filled (it became a trade), not_filled (the order never filled, or he cancelled it) or skipped. Default: watching."),
  reason: z.string().trim().max(300).transform((text) => text || null).nullable().describe("Why it wasn't filled or was skipped. An order he pulled himself is not_filled with “I cancelled it”."),
  priceAfter: FACTS.plan.priceAfter.nullable().describe("What price did afterwards."),
  tradeId: id.nullable().describe("The trade it became. Setting it makes the plan filled, and fills the trade's instrument, direction, stop, target and setup where they're empty."),
};

const commentField = commentText.optional().describe("Adds a comment, in Egor's words. Never Claude's own.");
export const planInput = z.strictObject(planShape).partial().extend({ comment: commentField });
export type PlanInput = z.input<typeof planInput>;
export const planUpdate = planInput.extend({ id });
export type PlanUpdate = z.input<typeof planUpdate>;

export const planFilter = z.strictObject({
  from: calendarDate.optional().describe("First day. Default: 30 days ago."),
  to: calendarDate.optional().describe("Last day. Default: today."),
  source: z.enum(LOGGED_SOURCES).optional(),
  kind: z.enum(PLAN_KINDS).optional(),
  status: z.enum(PLAN_STATUSES).optional(),
});

export type PlanView = {
  id: number;
  day: string;
  kind: PlanKind;
  source: (typeof LOGGED_SOURCES)[number];
  accountId: number | null;
  instrument: string | null;
  direction: Direction | null;
  entryPrice: string | null;
  stopPrice: string | null;
  targetPrice: string | null;
  size: string | null;
  setup: Named | null;
  belief: string | null;
  cancelIf: string | null;
  status: PlanStatus;
  reason: string | null;
  priceAfter: PriceAfter | null;
  /** Its day is over and nothing says what came of it. */
  overdue: boolean;
  tradeId: number | null;
  comments: Comment[];
  screenshots: Screenshot[];
  fromScreenshot: string[];
  coach: CoachReview | null;
  /** A filled plan is reviewed with its trade, so this is about the plan's own review. */
  reviewQueued: boolean;
  reviewQueuedAt: string | null;
  reviewStopped: StoppedReview | null;
  createdAt: string;
};

/** A plan in a list, with enough to change its status or start its trade. */
export type PlanRow = Omit<PlanView, "belief" | "cancelIf" | "comments" | "screenshots" | "fromScreenshot" | "coach" | "reviewQueuedAt" | "reviewStopped" | "createdAt"> & { screenshots: number; reviewed: boolean };

function requirePlan(planId: number): TradePlan {
  const row = getDb()
    .select()
    .from(tradePlans)
    .where(and(eq(tradePlans.id, planId), isNull(tradePlans.deletedAt)))
    .get();
  if (!row) throw notFound("Unknown planned trade.");
  return row;
}

export function planExists(planId: number): boolean {
  return !!getDb().select({ id: tradePlans.id }).from(tradePlans).where(and(eq(tradePlans.id, planId), isNull(tradePlans.deletedAt))).get();
}

function scalars(row: TradePlan, today: string) {
  const { id: planId, day, kind, source, accountId, instrument, direction, entryPrice, stopPrice, targetPrice, size, status, reason, priceAfter, tradeId } = row;
  return { id: planId, day, kind, source, accountId, instrument, direction, entryPrice, stopPrice, targetPrice, size, status, reason, priceAfter, tradeId, overdue: isOpenPlan(status) && day < today };
}

export function getPlan(planId: number): PlanView {
  const row = requirePlan(planId);
  return {
    ...scalars(row, tradingDay(new Date())),
    setup: setupById(row.setupId),
    belief: row.belief,
    cancelIf: row.cancelIf,
    comments: commentsOf({ planId }),
    screenshots: screenshotsOf({ planId }),
    fromScreenshot: fromScreenshot(row.marks),
    coach: row.coach,
    ...reviewState("review_plan", planId),
    createdAt: row.createdAt.toISOString(),
  };
}

/** The plan behind a trade, if it had one. */
export function planOfTrade(tradeId: number): PlanView | null {
  const row = getDb().select({ id: tradePlans.id }).from(tradePlans).where(and(eq(tradePlans.tradeId, tradeId), isNull(tradePlans.deletedAt))).get();
  return row ? getPlan(row.id) : null;
}

export function linkedTradeIds(): Set<number> {
  const rows = getDb().select({ tradeId: tradePlans.tradeId }).from(tradePlans).where(and(isNull(tradePlans.deletedAt), isNotNull(tradePlans.tradeId))).all();
  return new Set(rows.map((row) => row.tradeId!));
}

function planRows(where: (SQL | undefined)[], oldestFirst = false): PlanRow[] {
  const order = oldestFirst ? asc : desc;
  const rows = getDb()
    .select({ plan: tradePlans, setup: { id: setups.id, name: setups.name } })
    .from(tradePlans)
    .leftJoin(setups, eq(setups.id, tradePlans.setupId))
    .where(and(isNull(tradePlans.deletedAt), ...where))
    .orderBy(order(tradePlans.day), order(tradePlans.id))
    .all();
  const ids = rows.map((r) => r.plan.id);
  const shots = screenshotCounts("planId", ids);
  const queued = targetsWithOpenJob("review_plan", "trade_plans", ids);
  const today = tradingDay(new Date());
  return rows.map(({ plan, setup }) => ({
    ...scalars(plan, today),
    setup,
    screenshots: shots.get(plan.id) ?? 0,
    reviewed: plan.coach !== null,
    reviewQueued: queued.has(plan.id),
  }));
}

/** Plans by day, newest first. */
export function listPlans(input: z.input<typeof planFilter> = {}): { from: string; to: string; plans: PlanRow[] } {
  const { from: first, to: last, source, kind, status } = parseInput(planFilter, input);
  const to = last ?? tradingDay(new Date());
  const from = first ?? addDays(to, -29);
  if (from > to) throw invalid("from is after to.");
  const plans = planRows([
    gte(tradePlans.day, from),
    lte(tradePlans.day, to),
    source && eq(tradePlans.source, source),
    kind && eq(tradePlans.kind, kind),
    status && eq(tradePlans.status, status),
  ]);
  return { from, to, plans };
}

/** Every plan still on Watching or Order placed, whatever its day, oldest first. */
export function openPlans(): PlanRow[] {
  return planRows([inArray(tradePlans.status, OPEN_PLAN_STATUSES)], true);
}

export function anyPlans(): boolean {
  return !!getDb().select({ id: tradePlans.id }).from(tradePlans).where(isNull(tradePlans.deletedAt)).limit(1).get();
}

// Writing --------------------------------------------------------------------------------------

const factsOf = ({ instrument, direction, entryPrice, stopPrice, targetPrice, size, setupId, priceAfter }: TradePlan) => ({
  instrument,
  direction,
  entryPrice,
  stopPrice,
  targetPrice,
  size,
  setup: setupId,
  priceAfter,
});

/** There's something new to look at: on its trade once it has one, on its own once it's over. */
function requestPlanReview(plan: TradePlan): void {
  if (plan.tradeId !== null) requeueJobRow("review_trade", "trades", plan.tradeId);
  else if (isMissedPlan(plan.status)) requeueJobRow("review_plan", "trade_plans", plan.id);
}

function requireContent(planId: number): void {
  const { instrument, direction, entryPrice, stopPrice, targetPrice, size, setupId, belief, cancelIf } = requirePlan(planId);
  if ([instrument, direction, entryPrice, stopPrice, targetPrice, size, setupId, belief, cancelIf].some((value) => value !== null)) return;
  if (screenshotsOf({ planId }).length + commentsOf({ planId }).length === 0) throw invalid("Fill in at least one thing, or add a screenshot.");
}

function requireLinkable(planId: number, tradeId: number): void {
  const db = getDb();
  const trade = db.select({ kind: trades.kind }).from(trades).where(and(eq(trades.id, tradeId), isNull(trades.deletedAt))).get();
  if (!trade) throw notFound("Unknown trade.");
  if (trade.kind === "backtest") throw invalid("A backtest can't come from a planned trade.");
  const other = db.select({ id: tradePlans.id }).from(tradePlans).where(and(eq(tradePlans.tradeId, tradeId), ne(tradePlans.id, planId), isNull(tradePlans.deletedAt))).get();
  if (other) throw new ServiceError("conflict", "That trade is linked to another plan already.");
}

/** What a trade takes from its plan where it has nothing itself. Not the entry and size: those are what Egor meant to do, not what happened. */
export const HANDED_OVER = ["instrument", "direction", "stopPrice", "targetPrice", "setup"] as const;
type HandedOver = (typeof HANDED_OVER)[number];

/**
 * Fills the linked trade's empty fields. The plan's words, comments and screenshots aren't copied:
 * the trade shows them from the plan, so there is only ever one of each.
 */
function handOver(plan: TradePlan, tradeId: number, emptied: HandedOver[]): void {
  const trade = getDb().select().from(trades).where(eq(trades.id, tradeId)).get()!;
  const columnOf = (field: HandedOver) => (field === "setup" ? "setupId" : field);
  const current = Object.fromEntries(HANDED_OVER.map((field) => [field, trade[columnOf(field)]]));
  const taken = HANDED_OVER.filter((field) => plan[columnOf(field)] !== null && fillable(field, current, trade.marks) && !emptied.includes(field));
  if (taken.length === 0) return;
  const values = Object.fromEntries(taken.map((field) => [columnOf(field), plan[columnOf(field)]]));
  const read = taken.filter((field) => plan.marks[field] === "screenshot");
  // A worked-out P&L is worked out again.
  writeTrade({ ...trade, ...(trade.pnlAuto && { pnlMinor: null }), ...values, marks: markFilled(trade.marks, read) });
}

/** Saves a patch and does what follows from it: the link, the reason and the review queue. emptied: what the linked trade keeps empty. */
function savePlan(before: TradePlan, patch: Partial<TradePlan>, emptied: HandedOver[] = []): TradePlan {
  const next = { ...before, ...patch };
  if (patch.tradeId) {
    requireLinkable(before.id, patch.tradeId);
    next.status = "filled";
  } else if (next.status !== "filled") next.tradeId = null;
  // A reason only explains a trade that didn't happen.
  if (!isMissedPlan(next.status)) next.reason = null;
  next.marks = marksAfterEdit(before.marks, factsOf(before), factsOf(next));
  const saved = getDb()
    .update(tradePlans)
    .set({ ...next, updatedAt: new Date() })
    .where(eq(tradePlans.id, before.id))
    .returning()
    .get();

  const linked = saved.tradeId !== null && saved.tradeId !== before.tradeId;
  if (linked) handOver(saved, saved.tradeId!, emptied);
  const ended = isMissedPlan(saved.status) && saved.status !== before.status;
  const explained = isMissedPlan(saved.status) && (saved.reason !== before.reason || saved.priceAfter !== before.priceAfter);
  if (!isMissedPlan(saved.status)) dismissOpenJobs("trade_plans", saved.id, linked ? "Reviewed with its trade." : "The plan isn't over.");
  if (linked || ended || explained) requestPlanReview(saved);
  if (ended || saved.day !== before.day) dayChanged(saved.day, "futures_forex");
  return saved;
}

/** images: screenshots uploaded in the app, before the plan existed. */
export function createPlan(input: PlanInput, images: NewImage[] = []): PlanView {
  const { comment, setup, status, reason, priceAfter, tradeId, day, kind = currentTradingMode(), source = "futures", accountId, ...fields } = parseInput(planInput, input);
  return getDb().transaction(() => {
    const row = getDb()
      .insert(tradePlans)
      .values({ ...fields, kind, source, accountId: accountFor(kind, source, accountId), day: requirePastDay(day ?? tradingDay(new Date())), setupId: setupIdFor(setup ?? null, "futures_forex"), updatedAt: new Date() })
      .returning()
      .get();
    attachImages({ planId: row.id }, images);
    if (comment) getDb().insert(tradeComments).values({ planId: row.id, body: comment }).run();
    requireContent(row.id);
    dayChanged(row.day, "futures_forex");
    savePlan(row, defined({ status, reason, priceAfter, tradeId }));
    return getPlan(row.id);
  });
}

export function updatePlan(input: PlanUpdate): PlanView {
  const { id: planId, comment, setup, ...fields } = parseInput(planUpdate, input);
  return getDb().transaction(() => {
    const row = requirePlan(planId);
    if (fields.day) requirePastDay(fields.day);
    const [kind, accountId] = [fields.kind ?? row.kind, fields.accountId === undefined ? row.accountId : fields.accountId];
    if (accountId !== null && (fields.kind || fields.accountId)) requireKind(kind, accountId);
    savePlan(row, { ...defined(fields), ...(setup !== undefined && { setupId: setupIdFor(setup, "futures_forex", row.setupId) }) });
    if (comment) getDb().insert(tradeComments).values({ planId, body: comment }).run();
    requireContent(planId);
    return getPlan(planId);
  });
}

/** The account the plan's trade goes to. Undefined: the plan doesn't say, or the trade is of another kind. */
export function planAccount(planId: number, kind: TradeKind): number | null | undefined {
  const plan = requirePlan(planId);
  return plan.kind === kind ? (plan.accountId ?? undefined) : undefined;
}

/** Links a trade that was just logged from the plan. */
export function linkNewTrade(planId: number, tradeId: number, emptied: HandedOver[]): void {
  savePlan(requirePlan(planId), { tradeId }, emptied);
}

/** "Still waiting": the plan carries on today. */
export function keepWaiting(planId: number): PlanView {
  if (!isOpenPlan(requirePlan(planId).status)) throw new ServiceError("conflict", "This plan is over already.");
  return updatePlan({ id: planId, day: tradingDay(new Date()) });
}

/** Removed in the app only. A trade it became stays. */
export function deletePlan(planId: number): void {
  getDb().transaction(() => {
    requirePlan(planId);
    getDb().update(tradePlans).set({ deletedAt: new Date() }).where(eq(tradePlans.id, planId)).run();
    dismissOpenJobs("trade_plans", planId, "The plan was removed.");
  });
}

/** The trade was removed: its plan stays filled, without a trade. */
export function unlinkTrade(tradeId: number): void {
  getDb().update(tradePlans).set({ tradeId: null }).where(eq(tradePlans.tradeId, tradeId)).run();
}

/** A comment typed in the app. */
export function addPlanComment(input: { id: number; body: string }): PlanView {
  const { id: planId, body } = parseInput(z.strictObject({ id, body: commentText }), input);
  return getDb().transaction(() => {
    const row = requirePlan(planId);
    getDb().insert(tradeComments).values({ planId, body }).run();
    requestPlanReview(row);
    return getPlan(planId);
  });
}

export function addPlanScreenshot(planId: number, image: NewImage, after: boolean): void {
  getDb().transaction(() => {
    const row = requirePlan(planId);
    attachImages({ planId }, [image], after);
    requestPlanReview(row);
  });
}

/** A screenshot's note changed. */
export function planScreenshotNoted(planId: number): void {
  requestPlanReview(requirePlan(planId));
}

export function removePlanScreenshot(planId: number, screenshotId: number): void {
  getDb().transaction(() => {
    getDb().delete(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).run();
    if (planExists(planId)) requireContent(planId);
  });
}

// Claude's side ----------------------------------------------------------------------------------

export const planFacts = z.strictObject(FACTS.plan).partial();

/**
 * Fills empty fields from a screenshot and marks them. Whatever Egor filled in, or took out after
 * Claude had filled it, stays as it is. Returns the fields that were left alone.
 */
export function fillPlan(planId: number, given: z.output<typeof planFacts>): string[] {
  const row = requirePlan(planId);
  const { setup, ...facts } = defined(given);
  const setupId = setup === undefined ? undefined : idByName(setups, setup);
  const offered = Object.entries({ ...facts, ...(setup !== undefined && { setup: setupId ?? null }) });
  const current = factsOf(row);
  const taken = offered.filter(([field, value]) => value !== null && fillable(field, current, row.marks)).map(([field]) => field);
  if (taken.length) {
    const patch = Object.fromEntries(offered.filter(([field]) => taken.includes(field)).map(([field, value]) => [field === "setup" ? "setupId" : field, value]));
    getDb().update(tradePlans).set({ ...patch, marks: markFilled(row.marks, taken), updatedAt: new Date() }).where(eq(tradePlans.id, planId)).run();
  }
  return offered.map(([field]) => field).filter((field) => !taken.includes(field));
}

export function setPlanCoach(planId: number, review: CoachInput, origin?: ReviewOrigin): PlanView {
  requirePlan(planId);
  getDb().update(tradePlans).set({ coach: coachReview(review, origin) }).where(eq(tradePlans.id, planId)).run();
  return getPlan(planId);
}
