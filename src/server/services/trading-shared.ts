// What trades, plans and days have in common: the app day, the pieces of their input,
// screenshots, comments and the lists they pick from. Imports none of the three.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { emotions, ruleResults, settings, setupConditions, setups, tradeComments, tradeConditions, tradeScreenshots, tradeTags, trades, tradingDays, tradingRules, type Trade } from "@/db/schema";
import { TARGET_OF } from "@/lib/ai-queue";
import { dayFor, dublinInstant, TIME_ZONE } from "@/lib/day";
import { drawingSvg, type Drawing } from "@/lib/drawing";
import { forexPnl } from "@/lib/forex";
import { marketClosed, type MarketClosed } from "@/lib/market-days";
import { dedupeKey, parseDateTime } from "@/lib/trade-csv";
import { DIRECTIONS, parseDecimal, PRICE_AFTER, toMinor, TRADING_SIDES, type CoachReview, type ReviewOrigin, type TradingSide, sideOf } from "@/lib/trading";
import { env } from "@/server/env";
import { imageLinks, isMediaKey, type ImageLinks } from "@/server/media-links";
import { queuedJobs, requeueJobRow, stoppedJobs, type StoppedReview } from "./ai-queue-rows";
import { invalid, notFound, parseInput } from "./errors";
import { heldNewsOf, nearNewsOf } from "./news";
import { calendarDate } from "./validation";

const DEFAULT_DAY_END_HOUR = 4;
const NAME_MAX = 60;
export const TEXT_MAX = 4000;

export function dayEndHour(): number {
  return getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? DEFAULT_DAY_END_HOUR;
}

/** The app day a moment belongs to, ending at the day-end hour. */
export function tradingDay(at: Date): string {
  return dayFor(at, dayEndHour());
}

/** Why there's no trading that day: a weekend or a US bank holiday. Null on other days, and always for Solana, which never closes. */
export function closedOn(day: string, side: TradingSide): MarketClosed | null {
  return side === "solana" || env.tradesEveryDay ? null : marketClosed(day);
}

export function requirePastDay(day: string): string {
  if (day > tradingDay(new Date())) throw invalid("That day is in the future.");
  return day;
}

/** Stands in for an unknown entry time: noon is inside its app day whatever the day-end hour. */
export function noonOf(day: string): Date {
  return dublinInstant(day, "12:00");
}

// Input pieces -------------------------------------------------------------------------------

const decimalText = (what: string) =>
  z
    .union([z.string(), z.number()])
    .transform((value, ctx) => {
      const decimal = parseDecimal(value);
      if (decimal === null) {
        ctx.addIssue({ code: "custom", message: `${what} isn't a number.` });
        return z.NEVER;
      }
      return decimal;
    });

export const price = (what: string) => decimalText(what).refine((d) => !d.startsWith("-") && Number(d) > 0, `${what} must be above 0.`);

export const money = (what: string) => decimalText(what).transform((d) => toMinor(d));

export const instant = (what: string) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      const at = parseDateTime(value, "ymd", TIME_ZONE);
      if (!at) {
        ctx.addIssue({ code: "custom", message: `${what}: use YYYY-MM-DD HH:MM (Dublin time) or an ISO time with an offset.` });
        return z.NEVER;
      }
      return at;
    })
    .describe("YYYY-MM-DD HH:MM in Dublin time, or ISO 8601 with Z or an offset.");

/** For what is one a day and side. */
export const daySide = z
  .enum(TRADING_SIDES)
  .default("futures_forex")
  .describe("Which half of the journal: futures_forex or solana. Each has its own session plan and wrap-up for a day. Default: futures_forex.");

export const name = z.string().trim().min(1).max(NAME_MAX);
export const commentText = z.string().trim().min(1).max(TEXT_MAX);

const planFacts = {
  instrument: z.string().trim().min(1).max(40).describe("e.g. MES, NQ 03-27, EURUSD."),
  direction: z.enum(DIRECTIONS),
  entryPrice: price("Entry price").describe("A decimal, as text."),
  stopPrice: price("Stop"),
  targetPrice: price("Target"),
  size: price("Size").describe("Contracts for futures, lots for forex (0.10 is a mini lot)."),
  setup: name.describe("The setup's name."),
};

/** What can be read off a chart or an order ticket. These are the only fields Claude may fill in. */
export const FACTS = {
  plan: { ...planFacts, priceAfter: z.enum(PRICE_AFTER).describe("What price did after the plan: only from a screenshot that shows it.") },
  trade: {
    ...planFacts,
    entryAt: instant("Entry time"),
    exitAt: instant("Exit time"),
    exitPrice: price("Exit price"),
    worstPrice: price("Worst price").describe("The price that went furthest against the trade while it was open. Only for accounts whose rules look at open profit and loss."),
    bestPrice: price("Best price").describe("The price that went furthest in the trade's favour while it was open."),
    pnl: money("P&L").describe("P&L before fees in the account's currency, e.g. \"125.50\" or \"-40\"."),
  },
};

// Lists ----------------------------------------------------------------------------------------

export type Named = { id: number; name: string };

export function idByName<T extends typeof setups | typeof tradeTags | typeof emotions | typeof tradingRules>(table: T, value: string): number | undefined {
  return getDb()
    .select({ id: table.id })
    .from(table)
    .where(sql`lower(${table.name}) = lower(${value})`)
    .get()?.id;
}

/** The lists where an item can be for one side of the journal only. */
type SidedTable = typeof setups | typeof tradeTags | typeof tradingRules;

/** A name used on the side it wasn't for is for both from then on, so the pickers there show it too. */
export function shareWith(table: SidedTable, side: TradingSide, ids: number[]): void {
  if (ids.length === 0) return;
  getDb().update(table).set({ side: null }).where(and(inArray(table.id, ids), sql`${table.side} <> ${side}`)).run();
}

/** The setup's id; a new name adds it, for the side it was typed on. current: the one that's set already. */
export function setupIdFor(value: string | null, side: TradingSide, current: number | null = null): number | null {
  if (value === null) return null;
  const known = idByName(setups, value);
  if (known === undefined) return getDb().insert(setups).values({ name: value, side }).returning({ id: setups.id }).get().id;
  if (known !== current) shareWith(setups, side, [known]);
  return known;
}

export function setupById(setupId: number | null): Named | null {
  if (setupId === null) return null;
  return getDb().select({ id: setups.id, name: setups.name }).from(setups).where(eq(setups.id, setupId)).get() ?? null;
}

/** One thing that has to be there for a setup. */
export type Condition = { id: number; text: string };
/** met: whether it was there on this trade. null: the trade wasn't checked for it. */
export type ConditionMark = Condition & { met: boolean | null };

/** Its conditions, in his order. */
export function conditionsOf(setupId: number): Condition[] {
  return getDb()
    .select({ id: setupConditions.id, text: setupConditions.text })
    .from(setupConditions)
    .where(and(eq(setupConditions.setupId, setupId), eq(setupConditions.archived, false)))
    .orderBy(asc(setupConditions.position), asc(setupConditions.id))
    .all();
}

export function conditionMarks(tradeId: number, setupId: number | null): ConditionMark[] {
  if (setupId === null) return [];
  const met = new Map(getDb().select().from(tradeConditions).where(eq(tradeConditions.tradeId, tradeId)).all().map((row) => [row.conditionId, row.met]));
  return conditionsOf(setupId).map((condition) => ({ ...condition, met: met.get(condition.id) ?? null }));
}

/** there: the conditions that were met; the setup's others weren't. null: not checked after all. */
export function markConditions(tradeId: number, setupId: number | null, there: string[] | null): void {
  const conditions = setupId === null ? [] : conditionsOf(setupId);
  if (there?.length && conditions.length === 0) throw invalid("The trade's setup has no conditions to mark.");
  const wanted = (there ?? []).map((text) => {
    const found = conditions.find((one) => one.text.toLowerCase() === text.toLowerCase());
    if (!found) throw notFound(`Unknown condition “${text}”.`);
    return found.id;
  });
  if (conditions.length === 0) return;
  const db = getDb();
  db.delete(tradeConditions).where(and(eq(tradeConditions.tradeId, tradeId), inArray(tradeConditions.conditionId, conditions.map((one) => one.id)))).run();
  if (there) db.insert(tradeConditions).values(conditions.map(({ id }) => ({ tradeId, conditionId: id, met: wanted.includes(id) }))).run();
}

/**
 * Marks the rules that follow the setup's conditions: kept when all were there, broken when one was
 * missing, and no result while there's nothing to go by. Only for a trade whose own setup or
 * conditions changed: a change to the setup itself leaves the trades before it alone.
 */
export function markAutoRules(tradeId: number, { source, setupId }: Pick<Trade, "source" | "setupId">): void {
  const db = getDb();
  const side = sideOf(source);
  const rules = db.select({ id: tradingRules.id, side: tradingRules.side }).from(tradingRules).where(and(eq(tradingRules.auto, "conditions"), eq(tradingRules.archived, false))).all().filter((rule) => rule.side === null || rule.side === side);
  if (rules.length === 0) return;
  const marks = conditionMarks(tradeId, setupId);
  db.delete(ruleResults).where(and(eq(ruleResults.tradeId, tradeId), inArray(ruleResults.ruleId, rules.map((rule) => rule.id)))).run();
  if (marks.length === 0 || marks.some((one) => one.met === null)) return;
  const result = marks.every((one) => one.met) ? "followed" : "broken";
  db.insert(ruleResults).values(rules.map((rule) => ({ tradeId, ruleId: rule.id, result }) as const)).run();
}

/** Whether each trade had everything its setup asks for. One that wasn't checked isn't in it. */
export function conditionsMet(ids: number[]): Map<number, boolean> {
  if (ids.length === 0) return new Map();
  const rows = getDb()
    .select({ tradeId: tradeConditions.tradeId, met: sql<number>`min(${tradeConditions.met})` })
    .from(tradeConditions)
    .innerJoin(setupConditions, eq(setupConditions.id, tradeConditions.conditionId))
    .innerJoin(trades, and(eq(trades.id, tradeConditions.tradeId), eq(trades.setupId, setupConditions.setupId)))
    .where(and(inArray(tradeConditions.tradeId, ids), eq(setupConditions.archived, false)))
    .groupBy(tradeConditions.tradeId)
    .all();
  return new Map(rows.map((row) => [row.tradeId, row.met === 1]));
}

// Screenshots and comments ---------------------------------------------------------------------

/** What a screenshot or comment belongs to. */
export type JournalOwner = { tradeId: number } | { planId: number } | { dayId: number } | { sessionId: number } | { setupId: number };

export type Screenshot = { id: number; key: string; width: number; height: number; note: string | null; after: boolean; /** What he drew on it. */ drawing: Drawing | null } & ImageLinks;
export type Comment = { id: number; body: string; createdAt: string };

/** An uploaded image, before it belongs to anything. App only: it's what the upload answered. */
export const newImage = z.strictObject({
  key: z.string().refine((key) => key.startsWith("trade/") && isMediaKey(key), "Unknown image."),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type NewImage = z.output<typeof newImage>;
const newImages = z.array(newImage).max(20, "Add at most 20 screenshots at a time.");

function ownedBy(owner: JournalOwner) {
  if ("tradeId" in owner) return eq(tradeScreenshots.tradeId, owner.tradeId);
  if ("planId" in owner) return eq(tradeScreenshots.planId, owner.planId);
  if ("setupId" in owner) return eq(tradeScreenshots.setupId, owner.setupId);
  return "dayId" in owner ? eq(tradeScreenshots.dayId, owner.dayId) : eq(tradeScreenshots.sessionId, owner.sessionId);
}

export function screenshotsOf(owner: JournalOwner): Screenshot[] {
  return getDb()
    .select({ id: tradeScreenshots.id, key: tradeScreenshots.key, width: tradeScreenshots.width, height: tradeScreenshots.height, note: tradeScreenshots.note, after: tradeScreenshots.after, drawing: tradeScreenshots.drawing })
    .from(tradeScreenshots)
    .where(ownedBy(owner))
    .orderBy(asc(tradeScreenshots.id))
    .all()
    .map((shot) => ({ ...shot, ...imageLinks(shot.key) }));
}

/** What is drawn on these pictures, as SVG over each: for the copies Claude gets. */
export function drawnOver(keys: string[]): Map<string, string> {
  if (keys.length === 0) return new Map();
  const rows = getDb().select({ key: tradeScreenshots.key, width: tradeScreenshots.width, height: tradeScreenshots.height, drawing: tradeScreenshots.drawing }).from(tradeScreenshots).where(inArray(tradeScreenshots.key, keys)).all();
  return new Map(rows.flatMap(({ key, width, height, drawing }) => (drawing?.length ? [[key, drawingSvg(drawing, width, height)] as const] : [])));
}

export function attachImages(owner: JournalOwner, images: NewImage[], after = false): void {
  const values = parseInput(newImages, images).map((image) => ({ ...owner, ...image, after }));
  if (values.length) getDb().insert(tradeScreenshots).values(values).run();
}

export function commentsOf(owner: { tradeId: number } | { planId: number }): Comment[] {
  return getDb()
    .select()
    .from(tradeComments)
    .where("tradeId" in owner ? eq(tradeComments.tradeId, owner.tradeId) : eq(tradeComments.planId, owner.planId))
    .orderBy(asc(tradeComments.id))
    .all()
    .map((c) => ({ id: c.id, body: c.body, createdAt: c.createdAt.toISOString() }));
}

// Trades' columns -----------------------------------------------------------------------------

export function checkTimes({ entryAt, entryTimeKnown, exitAt }: Pick<Trade, "entryAt" | "entryTimeKnown" | "exitAt">): void {
  if (!entryTimeKnown) return void requirePastDay(tradingDay(entryAt));
  if (exitAt && exitAt.getTime() < entryAt.getTime()) throw invalid("The exit is before the entry.");
  if (entryAt.getTime() > Date.now() + 60_000) throw invalid("The entry is in the future.");
}

/** The worst and best price enclose the entry and the exit, whatever order they were typed in. */
export function checkRange({ direction, entryPrice, exitPrice, worstPrice, bestPrice }: Pick<Trade, "direction" | "entryPrice" | "exitPrice"> & Partial<Pick<Trade, "worstPrice" | "bestPrice">>): void {
  if (direction === null) return;
  const side = direction === "long" ? 1 : -1;
  const past = [entryPrice, exitPrice].flatMap((one) => (one === null ? [] : [side * Number(one)]));
  if (worstPrice && past.some((one) => side * Number(worstPrice) > one)) throw invalid("The worst price can’t be better than the entry or the exit.");
  if (bestPrice && past.some((one) => side * Number(bestPrice) < one)) throw invalid("The best price can’t be worse than the entry or the exit.");
}

/** A closed forex trade without a P&L gets one from its prices, when that can be known. */
export function withForexPnl(trade: Pick<Trade, "source" | "instrument" | "direction" | "entryPrice" | "exitPrice" | "size" | "currency" | "pnlMinor">) {
  if (trade.pnlMinor !== null || trade.source !== "forex") return { pnlMinor: trade.pnlMinor, pnlAuto: false };
  const pnlMinor = forexPnl(trade);
  return { pnlMinor, pnlAuto: pnlMinor !== null };
}

/** Writes changed columns with what follows from them: the P&L of a forex pair and the import key. */
export function writeTrade(next: Trade): Trade {
  checkTimes(next);
  checkRange(next);
  return getDb()
    .update(trades)
    .set({ ...next, ...withForexPnl(next), heldNews: heldNewsOf(next), nearNews: nearNewsOf(next), dedupeKey: next.positionKey ?? dedupeKey(next), updatedAt: new Date() })
    .where(eq(trades.id, next.id))
    .returning()
    .get();
}

// Reviews ----------------------------------------------------------------------------------------

export const HEADLINE_MAX = 80;
const part = z.string().trim().min(1).max(600);
/** Claude's three parts, the same for a trade, a plan and a day. */
export const coachInput = z.object({
  wentWrong: part.describe("Reviews: what went wrong. About his decisions, not the result. One to three sentences."),
  didWell: part.describe("Reviews: what he did well."),
  nextTime: part.describe("Reviews: one concrete thing to do next time."),
  headline: z.string().trim().min(1).max(HEADLINE_MAX).optional().describe(`Reviews: the whole review in one line of ${HEADLINE_MAX} characters at most, for lists. Say what mattered, not whether it won.`),
  couldntRead: z.string().trim().min(1).max(300).optional().describe("Reviews: what the screenshots didn't show clearly enough to fill in."),
});
export type CoachInput = z.output<typeof coachInput>;

export function coachReview({ couldntRead, headline, ...parts }: CoachInput, origin?: ReviewOrigin): CoachReview {
  return { ...parts, ...(headline && { headline }), couldntRead: couldntRead ?? null, reviewedAt: new Date().toISOString(), ...origin };
}

/** Where a review stands in Claude's queue: waiting, or how it was stopped. Both empty: neither. */
export type ReviewState = { reviewQueued: boolean; /** ISO. */ reviewQueuedAt: string | null; reviewStopped: StoppedReview | null };

export function reviewStates(type: "review_trade" | "review_plan" | "review_day", ids: number[]): (id: number) => ReviewState {
  const table = TARGET_OF[type];
  const queued = queuedJobs(type, table, ids);
  const stopped = stoppedJobs(type, table, ids);
  return (id) => ({ reviewQueued: queued.has(id), reviewQueuedAt: queued.get(id)?.toISOString() ?? null, reviewStopped: stopped.get(id) ?? null });
}

export function reviewState(type: "review_trade" | "review_plan" | "review_day", targetId: number): ReviewState {
  return reviewStates(type, [targetId])(targetId);
}

/** The day has something new. Its review is queued again if Egor has wrapped the day up already. */
export function dayChanged(day: string, side: TradingSide): void {
  const row = getDb()
    .select({ id: tradingDays.id })
    .from(tradingDays)
    .where(and(eq(tradingDays.date, parseInput(calendarDate, day)), eq(tradingDays.side, side), eq(tradingDays.reviewOnly, false)))
    .get();
  if (row) requeueJobRow("review_day", "trading_days", row.id);
}

export function screenshotCounts(column: "tradeId" | "planId", ids: number[]): Map<number, number> {
  if (ids.length === 0) return new Map();
  const owner = tradeScreenshots[column];
  const rows = getDb()
    .select({ id: owner, n: sql<number>`count(*)` })
    .from(tradeScreenshots)
    .where(inArray(owner, ids))
    .groupBy(owner)
    .all();
  return new Map(rows.map((r) => [r.id!, r.n]));
}
