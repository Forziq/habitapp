// The trading journal (§6): trades for every source, their tags, emotions, rules, comments and
// screenshots, the day's session (plan and mood tap), and the lists they pick from.
// Planned trades are in trade-plans.ts, days and their wrap-ups in trading-days.ts.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import {
  emotions,
  ruleResults,
  setupConditions,
  setups,
  tradeComments,
  tradeEmotions,
  tradeScreenshots,
  tradeTagLinks,
  tradeTags,
  trades,
  tradingAccounts,
  tradingDays,
  tradingInstruments,
  tradingRules,
  tradingSessions,
  type Trade,
  type TradingSession,
} from "@/db/schema";
import { drawingSchema } from "@/lib/drawing";
import { tradePips, type Pips } from "@/lib/forex";
import { solanaGroups, type SolanaGroups } from "@/lib/solana/stats";
import { addDays, appDayRange, dublinParts } from "@/lib/day";
import type { MarketClosed } from "@/lib/market-days";
import type { HeldNews } from "@/lib/news";
import type { NotCounted } from "@/lib/prop-engine";
import { fillable, fromScreenshot, markFilled, marksAfterEdit } from "@/lib/field-marks";
import { dedupeKey } from "@/lib/trade-csv";
import {
  BIASES,
  CURRENCY_RE,
  LOGGED_SOURCES,
  RULE_RESULTS,
  SOL_CURRENCY,
  TAG_POLARITIES,
  TRADE_KINDS,
  TRADE_SOURCES,
  TRADING_SIDES,
  minorToDecimal,
  missingDetails,
  netMinor,
  outcomeOf,
  sideOf,
  tradeR,
  tradingStats,
  type Bias,
  type CoachReview,
  type Direction,
  type NeededDetail,
  type Outcome,
  type RuleResult,
  type TagPolarity,
  type TradeKind,
  type TradeSource,
  type TradingSide,
  type ReviewOrigin,
  type TradingStats,
  tradeName,
  type TradingMode,
} from "@/lib/trading";
import { rulesKept, type RulesKept } from "@/lib/trading-calm";
import { dismissOpenJobs, queueJobRow, requeueJobRow, targetsWithOpenJob, type StoppedReview } from "./ai-queue-rows";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { forgetShot } from "./extension-captures";
import { heldNewsOf, nearNewsOf } from "./news";
import { accountFor, activePracticeId, notCountedIn, requireKind, seesOpenProfit } from "./practice";
import { solanaDetail, solanaFacts, solanaTotals, voidPosition, type SolanaDetail, type SolanaFacts, type SolanaTotals } from "./solana-positions";
import { anyPlans, HANDED_OVER, linkedTradeIds, linkNewTrade, openPlans, planAccount, planOfTrade, planScreenshotNoted, removePlanScreenshot, unlinkTrade, type PlanRow, type PlanView } from "./trade-plans";
import {
  attachImages,
  checkRange,
  checkTimes,
  closedOn,
  coachReview,
  commentsOf,
  commentText,
  conditionMarks,
  conditionsMet,
  dayChanged,
  dayEndHour,
  daySide,
  FACTS,
  idByName,
  markAutoRules,
  markConditions,
  money,
  name,
  noonOf,
  reviewState,
  reviewStates,
  screenshotCounts,
  screenshotsOf,
  setupById,
  setupIdFor,
  shareWith,
  tradingDay,
  withForexPnl,
  writeTrade,
  type CoachInput,
  type Comment,
  type ConditionMark,
  type Named,
  type NewImage,
  type ReviewState,
  type Screenshot,
} from "./trading-shared";
import { currentTradingMode } from "./settings";
import { calendarDate, defined, id } from "./validation";

export { tradingDay } from "./trading-shared";

export const ruleMark = z.strictObject({ rule: name.describe("The rule's name."), result: z.enum(RULE_RESULTS) });

export const CONDITION_MAX = 120;
export const CONDITIONS_MAX = 12;

const tradeKind = z.enum(TRADE_KINDS);
const tradeSide = z.enum(TRADING_SIDES).describe("One half of the journal: futures_forex or solana. Default: both.");

/** SOL amounts have nine decimals and only come from the wallet, so nothing typed can be in SOL. */
const typedCurrency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(CURRENCY_RE, "Use a 3-letter currency code.")
  .refine((code) => code !== SOL_CURRENCY, "Trades in SOL come from your Solana wallet.");

const tradeShape = {
  source: z.enum(LOGGED_SOURCES),
  kind: tradeKind.describe("live: real money. paper: a demo account in real time. backtest: practice on past charts, with the chart's times."),
  accountId: id.nullable().describe("A trading account (list_trading_lists). Its currency is the trade's. Left out, a new paper trade goes to the practice account he is playing now; null keeps it out of any."),
  day: calendarDate.describe("The trade's day, only while its entry time isn't known. Default: today."),
  instrument: FACTS.trade.instrument.nullable(),
  direction: FACTS.trade.direction.nullable(),
  entryAt: FACTS.trade.entryAt.nullable().describe("YYYY-MM-DD HH:MM in Dublin time, or ISO 8601 with Z or an offset. Null when it isn't known: day says which day it was."),
  exitAt: FACTS.trade.exitAt.nullable().describe("Null or left out while the trade is open."),
  entryPrice: FACTS.trade.entryPrice.nullable(),
  exitPrice: FACTS.trade.exitPrice.nullable(),
  worstPrice: FACTS.trade.worstPrice.nullable(),
  bestPrice: FACTS.trade.bestPrice.nullable(),
  stopPrice: FACTS.trade.stopPrice.nullable().describe("Where the stop was. R is worked out from it."),
  targetPrice: FACTS.trade.targetPrice.nullable(),
  size: FACTS.trade.size.nullable(),
  pnl: FACTS.trade.pnl.nullable().describe("P&L before fees in the account's currency, e.g. \"125.50\" or \"-40\". Null while open. Left out for a closed forex trade, it's worked out from the prices when the pair has the account's currency in it."),
  fees: money("Fees").describe("Commission and other costs, as a positive amount."),
  currency: typedCurrency.describe("Only without an account. Default USD."),
  setup: FACTS.trade.setup.nullable().describe("The setup's name; a new name adds it."),
  tags: z.array(name).max(20).describe("Mistake or positive tag names, from list_trading_lists."),
  emotions: z.array(name).max(10).describe("Emotion names, from list_trading_lists."),
  rules: z.array(ruleMark).max(30).describe("Rules marked followed or broken. Replaces the marks. A rule with auto in list_trading_lists marks itself from the setup's conditions: leave it out and send conditions instead."),
  conditions: z.array(z.string().trim().min(1).max(CONDITION_MAX)).max(CONDITIONS_MAX).nullable().describe("Which of its setup's conditions were there, by their text (get_setup). The setup's others are then marked missing. [] when none was; null takes the marks back. Only what Egor said or a chart shows plainly."),
  lesson: z.string().trim().max(500).nullable(),
};

export const tradeInput = z.strictObject({
  ...z.strictObject(tradeShape).partial().shape,
  source: tradeShape.source.default("futures"),
  kind: tradeShape.kind.optional().describe("live: real money. paper: a demo account in real time. backtest: practice on past charts, with the chart's times. Default: the mode the Trading tab is in (get_settings, tradingMode)."),
  comment: commentText.optional().describe("Egor's comment, in his words."),
  planId: id.optional().describe("The planned trade it came from: the plan becomes filled, the two are linked, and an instrument, direction, stop, target or setup left out here comes from the plan."),
});
export type TradeInput = z.input<typeof tradeInput>;

export const tradeUpdate = z.strictObject(tradeShape).partial().extend({ id, comment: commentText.optional().describe("Adds a comment, in Egor's words.") });
export type TradeUpdate = z.input<typeof tradeUpdate>;

export const tradeFilter = z.strictObject({
  from: calendarDate.optional().describe("First day (app days, by entry). Default: 30 days ago."),
  to: calendarDate.optional().describe("Last day. Default: today."),
  source: z.enum(TRADE_SOURCES).optional(),
  side: tradeSide.optional(),
  kind: tradeKind.optional().describe("Default: all three."),
  accountId: id.optional(),
  setup: name.optional(),
  tag: name.optional(),
  limit: z.number().int().min(1).max(200).optional().describe("Default 50."),
  before: id.optional().describe("For the next page: the last id of the previous one."),
});
export type TradeFilter = z.input<typeof tradeFilter>;

export const sessionInput = z.strictObject({
  date: calendarDate.optional().describe("The trading day. Default: today."),
  side: daySide,
  plan: z.string().trim().max(1000).nullable().optional().describe("The pre-market plan, a few lines."),
  bias: z.enum(BIASES).nullable().optional(),
  maxTrades: z.number().int().min(1).max(50).nullable().optional(),
  mood: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .optional()
    .describe("Pre-session mood 1–5. Only when Egor says it: never guess."),
});
export type SessionInput = z.input<typeof sessionInput>;

// Views --------------------------------------------------------------------------------------

export type { Named } from "./trading-shared";
export type TagView = Named & { polarity: TagPolarity };

export type TradeView = {
  id: number;
  source: TradeSource;
  kind: TradeKind;
  account: (Named & { currency: string; practice: boolean }) | null;
  instrument: string | null;
  direction: Direction | null;
  /** Null when the time isn't known. */
  entryAt: string | null;
  exitAt: string | null;
  /** The app day of the entry, and Dublin wall-clock times. */
  day: string;
  entryTime: string | null;
  exitTime: string | null;
  /** What it still needs. Until that's empty it isn't in the stats. */
  missing: NeededDetail[];
  open: boolean;
  entryPrice: string | null;
  exitPrice: string | null;
  stopPrice: string | null;
  targetPrice: string | null;
  /** The worst and best price while it was open. */
  worstPrice: string | null;
  bestPrice: string | null;
  size: string | null;
  currency: string;
  /** Decimal strings in currency. net = pnl − fees; null while open. */
  pnl: string | null;
  /** The P&L was worked out from a forex pair's prices, not typed. */
  pnlAuto: boolean;
  fees: string;
  net: string | null;
  netMinor: number | null;
  /** Forex pairs only. */
  pips: Pips | null;
  /** Solana only: the position behind the trade. */
  solana: SolanaDetail | null;
  r: number | null;
  outcome: Outcome | null;
  setup: Named | null;
  tags: TagView[];
  emotions: Named[];
  /** auto: it marked itself. */
  rules: (Named & { result: RuleResult; auto: boolean })[];
  /** What its setup asks for, and which of it was there. */
  conditions: ConditionMark[];
  lesson: string | null;
  /** Looking back on a closed day: whether he'd take it again. Null: not asked yet. */
  takeAgain: "yes" | "no" | null;
  comments: Comment[];
  /** thumb and full are signed links on this site, valid for about 10 minutes. */
  screenshots: Screenshot[];
  /** The plan it came from. */
  plan: PlanView | null;
  /** Fields Claude read from a screenshot and Egor hasn't changed. */
  fromScreenshot: string[];
  coach: CoachReview | null;
  /** A review from before the coach, still readable. */
  claude: { notes: string | null; flags: string[]; addition: string | null; reviewedAt: string } | null;
  reviewQueued: boolean;
  reviewQueuedAt: string | null;
  /** Its review was taken back by Egor, or closed by Claude with a reason. */
  reviewStopped: StoppedReview | null;
  /** High and medium news that came out while it was open. */
  heldNews: HeldNews[];
  /** Its practice account leaves it out, and why. */
  notCounted: NotCounted["why"] | null;
  /** Its practice account's rules look at open profit and loss, so the worst and best price matter. */
  wantsRange: boolean;
  importId: number | null;
  createdAt: string;
};

export type TradeRow = Pick<
  TradeView,
  "id" | "source" | "kind" | "instrument" | "direction" | "day" | "entryAt" | "entryTime" | "exitAt" | "exitTime" | "missing" | "open" | "currency" | "net" | "netMinor" | "r" | "outcome" | "reviewQueued" | "heldNews" | "notCounted"
> & {
  pips: number | null;
  setup: string | null;
  /** What the rules marked on it say. null: none was marked. */
  rules: RulesKept;
  screenshots: number;
  reviewed: boolean;
  /** Solana only: what the wallet says, in SOL. */
  onChain: Pick<SolanaFacts, "holdSeconds" | "solIn" | "stillIn" | "roi"> | null;
};

export type SessionView = {
  date: string;
  side: TradingSide;
  plan: string | null;
  bias: Bias | null;
  maxTrades: number | null;
  mood: number | null;
  trades: number;
  /** Charts from before trading. The wrap-up has its own. */
  screenshots: Screenshot[];
};

const hhmm = (at: Date) => {
  const { hour, minute } = dublinParts(at);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

function requireTradeRow(tradeId: number): Trade {
  const row = getDb()
    .select()
    .from(trades)
    .where(and(eq(trades.id, tradeId), isNull(trades.deletedAt)))
    .get();
  if (!row) throw notFound("Unknown trade.");
  return row;
}

export function tradeExists(tradeId: number): boolean {
  return !!getDb().select({ id: trades.id }).from(trades).where(and(eq(trades.id, tradeId), isNull(trades.deletedAt))).get();
}

const openReviews = (ids: number[]) => targetsWithOpenJob("review_trade", "trades", ids);

const isOpenTrade = (row: Pick<Trade, "exitAt" | "exitPrice">) => row.exitAt === null && row.exitPrice === null;

/** In SQL what missingDetails() checks: a trade without all of these stays out of every figure. */
export const isComplete = and(isNotNull(trades.instrument), isNotNull(trades.direction), eq(trades.entryTimeKnown, true), isNotNull(trades.entryPrice), isNotNull(trades.size));

/** known: a Solana position decides its own outcome, with room for a breakeven. */
function numbers(row: Trade, known?: Outcome | null) {
  const net = netMinor(row.pnlMinor, row.feesMinor);
  return {
    pnl: row.pnlMinor === null ? null : minorToDecimal(row.pnlMinor, row.currency),
    fees: minorToDecimal(row.feesMinor, row.currency),
    net: net === null ? null : minorToDecimal(net, row.currency),
    netMinor: net,
    r: tradeR(row),
    pips: row.source === "forex" ? tradePips(row) : null,
    outcome: net === null ? null : (known ?? outcomeOf(net)),
    missing: missingDetails(row),
    open: isOpenTrade(row),
  };
}

export function getTrade(tradeId: number): TradeView {
  const db = getDb();
  const row = requireTradeRow(tradeId);
  const account = row.accountId
    ? (db.select({ id: tradingAccounts.id, name: tradingAccounts.name, currency: tradingAccounts.currency, practice: tradingAccounts.practice }).from(tradingAccounts).where(eq(tradingAccounts.id, row.accountId)).get() ?? null)
    : null;
  const tags = db
    .select({ id: tradeTags.id, name: tradeTags.name, polarity: tradeTags.polarity })
    .from(tradeTagLinks)
    .innerJoin(tradeTags, eq(tradeTags.id, tradeTagLinks.tagId))
    .where(eq(tradeTagLinks.tradeId, tradeId))
    .orderBy(asc(tradeTags.name))
    .all();
  const feelings = db
    .select({ id: emotions.id, name: emotions.name })
    .from(tradeEmotions)
    .innerJoin(emotions, eq(emotions.id, tradeEmotions.emotionId))
    .where(eq(tradeEmotions.tradeId, tradeId))
    .orderBy(asc(emotions.name))
    .all();
  const rules = db
    .select({ id: tradingRules.id, name: tradingRules.name, result: ruleResults.result, auto: tradingRules.auto })
    .from(ruleResults)
    .innerJoin(tradingRules, eq(tradingRules.id, ruleResults.ruleId))
    .where(eq(ruleResults.tradeId, tradeId))
    .orderBy(asc(tradingRules.name))
    .all();
  return {
    id: row.id,
    source: row.source,
    kind: row.kind,
    account,
    instrument: row.instrument,
    direction: row.direction,
    entryAt: row.entryTimeKnown ? row.entryAt.toISOString() : null,
    exitAt: row.exitAt?.toISOString() ?? null,
    day: tradingDay(row.entryAt),
    entryTime: row.entryTimeKnown ? hhmm(row.entryAt) : null,
    exitTime: row.exitAt ? hhmm(row.exitAt) : null,
    entryPrice: row.entryPrice,
    exitPrice: row.exitPrice,
    stopPrice: row.stopPrice,
    targetPrice: row.targetPrice,
    worstPrice: row.worstPrice,
    bestPrice: row.bestPrice,
    size: row.size,
    currency: row.currency,
    ...numbers(row, solanaFacts([row.id]).get(row.id)?.outcome),
    solana: row.source === "solana" ? solanaDetail(row.id) : null,
    pnlAuto: row.pnlAuto,
    setup: setupById(row.setupId),
    tags,
    emotions: feelings,
    rules: rules.map(({ auto, ...rule }) => ({ ...rule, auto: auto !== null })),
    conditions: conditionMarks(tradeId, row.setupId),
    lesson: row.lesson,
    takeAgain: row.takeAgain,
    comments: commentsOf({ tradeId }),
    screenshots: screenshotsOf({ tradeId }),
    plan: planOfTrade(tradeId),
    fromScreenshot: fromScreenshot(row.marks),
    coach: row.coach,
    claude: row.claudeReviewedAt
      ? { notes: row.claudeNotes, flags: row.claudeFlags ?? [], addition: row.claudeAddition, reviewedAt: row.claudeReviewedAt.toISOString() }
      : null,
    heldNews: row.heldNews ?? [],
    ...reviewState("review_trade", row.id),
    notCounted: account?.practice ? (notCountedIn([account.id]).get(row.id) ?? null) : null,
    wantsRange: account?.practice ? seesOpenProfit(account.id) : false,
    importId: row.importId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function dayBounds(from: string, to: string): { start: Date; end: Date } {
  const hour = dayEndHour();
  return { start: appDayRange(from, hour).start, end: appDayRange(to, hour).end };
}

function defaultRange(filter: { from?: string; to?: string }, days = 30): { from: string; to: string } {
  const today = tradingDay(new Date());
  const to = filter.to ?? today;
  const from = filter.from ?? addDays(to, -(days - 1));
  if (from > to) throw invalid("from is after to.");
  return { from, to };
}

export type ClosedTrade = { id: number; day: string; name: string; currency: string; netMinor: number };

/** Closed trades with all their details, oldest first: the ones the stats count too. */
export function closedTrades({ from, to, kind, side, currency }: { from: string; to: string; kind: TradeKind; side?: TradingSide; currency?: string }): ClosedTrade[] {
  const { start, end } = dayBounds(from, to);
  return getDb()
    .select()
    .from(trades)
    .where(
      and(
        isNull(trades.deletedAt),
        isComplete,
        isNotNull(trades.pnlMinor),
        eq(trades.kind, kind),
        gte(trades.entryAt, start),
        lt(trades.entryAt, end),
        side ? onSide(side) : undefined,
        currency ? eq(trades.currency, currency) : undefined,
      ),
    )
    .orderBy(asc(trades.entryAt), asc(trades.id))
    .all()
    .map((row) => ({ id: row.id, day: tradingDay(row.entryAt), name: tradeName(row, "Trade"), currency: row.currency, netMinor: netMinor(row.pnlMinor, row.feesMinor)! }));
}

/** How a trade stands against the rules there were on its day. unchecked: none is broken, and at least one isn't marked. */
export type RulesStanding = "kept" | "broken" | "unchecked";

/**
 * Futures and forex trades against every rule that was on the list on their day: a rule added later,
 * or archived by then, isn't asked of them. A trade from before there were any isn't in it.
 */
export function rulesStanding(given: Pick<ClosedTrade, "id" | "day">[]): Map<number, RulesStanding> {
  if (given.length === 0) return new Map();
  const db = getDb();
  const rules = db
    .select()
    .from(tradingRules)
    .all()
    .filter((rule) => rule.side !== "solana" && (!rule.archived || rule.archivedAt !== null))
    .map((rule) => ({ id: rule.id, from: tradingDay(rule.createdAt), until: rule.archivedAt && tradingDay(rule.archivedAt) }));
  const marks = new Map<number, Map<number, RuleResult>>();
  for (const { tradeId, ruleId, result } of db.select().from(ruleResults).where(inArray(ruleResults.tradeId, given.map((trade) => trade.id))).all()) {
    marks.set(tradeId, (marks.get(tradeId) ?? new Map()).set(ruleId, result));
  }
  return new Map(
    given.flatMap(({ id: tradeId, day }) => {
      const asked = rules.filter((rule) => rule.from <= day && (rule.until === null || day < rule.until));
      if (asked.length === 0) return [];
      const own = marks.get(tradeId) ?? new Map<number, RuleResult>();
      const standing = [...own.values()].includes("broken") ? "broken" : asked.every((rule) => own.has(rule.id)) ? "kept" : "unchecked";
      return [[tradeId, standing] as const];
    }),
  );
}

/** Every currency there is a trade or an account in, the most used first. */
export function tradingCurrencies(): string[] {
  const db = getDb();
  const used = db.select({ currency: trades.currency }).from(trades).where(isNull(trades.deletedAt)).groupBy(trades.currency).orderBy(desc(sql`count(*)`)).all();
  const accounts = db.select({ currency: tradingAccounts.currency }).from(tradingAccounts).where(eq(tradingAccounts.archived, false)).all();
  return [...new Set([...used, ...accounts].map((row) => row.currency))];
}

const hasTag = (tag: string): SQL =>
  inArray(trades.id, getDb().select({ id: tradeTagLinks.tradeId }).from(tradeTagLinks).where(eq(tradeTagLinks.tagId, idByName(tradeTags, tag) ?? -1)));

export const onSide = (side: TradingSide) => (side === "solana" ? eq(trades.source, "solana") : ne(trades.source, "solana"));

/** The rules each trade broke, by trade. One without a marked rule isn't in it. */
export function brokenRulesOf(ids: number[]): Map<number, string[]> {
  const broken = new Map<number, string[]>();
  if (ids.length === 0) return broken;
  const marks = getDb()
    .select({ tradeId: ruleResults.tradeId, name: tradingRules.name, result: ruleResults.result })
    .from(ruleResults)
    .innerJoin(tradingRules, eq(tradingRules.id, ruleResults.ruleId))
    .where(inArray(ruleResults.tradeId, ids))
    .all();
  for (const mark of marks) broken.set(mark.tradeId, [...(broken.get(mark.tradeId) ?? []), ...(mark.result === "broken" ? [mark.name] : [])]);
  return broken;
}

/** Trades, newest first, as compact rows. */
export function listTrades(input: TradeFilter = {}): { trades: TradeRow[]; from: string; to: string; next: number | null } {
  const filter = parseInput(tradeFilter, input);
  const { from, to } = defaultRange(filter);
  const { start, end } = dayBounds(from, to);
  const limit = filter.limit ?? 50;
  const where: (SQL | undefined)[] = [isNull(trades.deletedAt), gte(trades.entryAt, start), lt(trades.entryAt, end)];
  if (filter.source) where.push(eq(trades.source, filter.source));
  if (filter.side) where.push(onSide(filter.side));
  if (filter.kind) where.push(eq(trades.kind, filter.kind));
  if (filter.accountId) where.push(eq(trades.accountId, filter.accountId));
  if (filter.before) {
    // Newest first by entry, so the next page starts after that trade's entry, not after its id.
    const last = getDb().select({ entryAt: trades.entryAt }).from(trades).where(eq(trades.id, filter.before)).get();
    if (!last) throw notFound("Unknown trade.");
    where.push(or(lt(trades.entryAt, last.entryAt), and(eq(trades.entryAt, last.entryAt), lt(trades.id, filter.before))));
  }
  if (filter.setup) where.push(eq(trades.setupId, idByName(setups, filter.setup) ?? -1));
  if (filter.tag) where.push(hasTag(filter.tag));
  const db = getDb();
  const rows = db
    .select({ trade: trades, setup: setups.name })
    .from(trades)
    .leftJoin(setups, eq(setups.id, trades.setupId))
    .where(and(...where))
    .orderBy(desc(trades.entryAt), desc(trades.id))
    .limit(limit + 1)
    .all();
  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.trade.id);
  const shots = screenshotCounts("tradeId", ids);
  const queued = openReviews(ids);
  const broken = brokenRulesOf(ids);
  const facts = solanaFacts(page.filter((r) => r.trade.source === "solana").map((r) => r.trade.id));
  const left = notCountedIn([...new Set(page.flatMap((r) => r.trade.accountId ?? []))]);
  return {
    from,
    to,
    next: rows.length > limit ? page[page.length - 1].trade.id : null,
    trades: page.map(({ trade, setup }) => {
      const chain = facts.get(trade.id);
      const { net, netMinor: minor, r, outcome, pips, missing, open } = numbers(trade, chain?.outcome);
      return {
        id: trade.id,
        source: trade.source,
        kind: trade.kind,
        open,
        missing,
        instrument: trade.instrument,
        direction: trade.direction,
        day: tradingDay(trade.entryAt),
        entryAt: trade.entryTimeKnown ? trade.entryAt.toISOString() : null,
        entryTime: trade.entryTimeKnown ? hhmm(trade.entryAt) : null,
        exitAt: trade.exitAt?.toISOString() ?? null,
        exitTime: trade.exitAt ? hhmm(trade.exitAt) : null,
        currency: trade.currency,
        net,
        netMinor: minor,
        r,
        pips: pips?.result ?? null,
        outcome,
        setup,
        rules: rulesKept(broken.get(trade.id)),
        screenshots: shots.get(trade.id) ?? 0,
        reviewed: trade.coach !== null || trade.claudeReviewedAt !== null,
        reviewQueued: queued.has(trade.id),
        heldNews: trade.heldNews ?? [],
        notCounted: left.get(trade.id) ?? null,
        onChain: chain ? { holdSeconds: chain.holdSeconds, solIn: chain.solIn, stillIn: chain.stillIn, roi: chain.roi } : null,
      };
    }),
  };
}

/** Whether one side has ever had a trade of this kind. */
export function hasTrades(side: TradingSide, kind?: TradeKind): boolean {
  return !!getDb().select({ id: trades.id }).from(trades).where(and(isNull(trades.deletedAt), onSide(side), kind ? eq(trades.kind, kind) : undefined)).limit(1).get();
}

/** Trades the stats leave out until they have their details, newest first. */
export function tradesNeedingDetails({ from, to, side, kind }: { from: string; to: string; side: TradingSide; kind?: TradeKind }): { id: number; name: string; day: string; missing: NeededDetail[] }[] {
  const { start, end } = dayBounds(from, to);
  return getDb()
    .select()
    .from(trades)
    .where(and(isNull(trades.deletedAt), onSide(side), kind ? eq(trades.kind, kind) : undefined, gte(trades.entryAt, start), lt(trades.entryAt, end), sql`not (${isComplete})`))
    .orderBy(desc(trades.entryAt), desc(trades.id))
    .all()
    .map((row) => ({ id: row.id, name: tradeName(row, "Trade"), day: tradingDay(row.entryAt), missing: missingDetails(row) }));
}

export type TradeReview = { tradeId: number; name: string; day: string; time: string | null; coach: CoachReview | null } & ReviewState;

/** The reviews of the latest day with trades, oldest trade first, for the coach on the journal's page. */
export function latestReviews(side: TradingSide, kind?: TradeKind): TradeReview[] {
  const db = getDb();
  const mine = and(isNull(trades.deletedAt), onSide(side), kind ? eq(trades.kind, kind) : undefined);
  const latest = db.select({ entryAt: trades.entryAt }).from(trades).where(mine).orderBy(desc(trades.entryAt)).limit(1).get();
  if (!latest) return [];
  const day = tradingDay(latest.entryAt);
  const { start, end } = dayBounds(day, day);
  const rows = db.select().from(trades).where(and(mine, gte(trades.entryAt, start), lt(trades.entryAt, end))).orderBy(asc(trades.entryAt), asc(trades.id)).all();
  const stateOf = reviewStates("review_trade", rows.map((row) => row.id));
  return rows.map((row) => ({ tradeId: row.id, name: tradeName(row, "Trade"), day, time: row.entryTimeKnown ? hhmm(row.entryAt) : null, coach: row.coach, ...stateOf(row.id) }));
}

/** Trades a plan could have become, e.g. from an import: around its day or later, and not linked yet. */
export function linkableTrades(plan: Pick<PlanView, "day">): TradeRow[] {
  const taken = linkedTradeIds();
  return listTrades({ from: addDays(plan.day, -7), to: tradingDay(new Date()), limit: 200 }).trades.filter((trade) => trade.kind !== "backtest" && trade.source !== "solana" && !taken.has(trade.id));
}

// Writing trades -----------------------------------------------------------------------------

function requireNamed<T extends typeof tradeTags | typeof emotions | typeof tradingRules>(table: T, names: string[], what: string): number[] {
  return [...new Set(names.map((n) => n.toLowerCase()))].map((lower) => {
    const found = idByName(table, lower);
    if (!found) throw invalid(`Unknown ${what} “${names.find((n) => n.toLowerCase() === lower)}”. See list_trading_lists.`);
    return found;
  });
}

function accountCurrency(accountId: number): string {
  const account = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!account) throw notFound("Unknown trading account.");
  return account.currency;
}

type Links = { tags?: string[]; emotions?: string[]; rules?: { rule: string; result: RuleResult }[] };

function writeLinks(tradeId: number, side: TradingSide, links: Links): void {
  const db = getDb();
  /** Of the names given, those the trade didn't have. */
  const added = (ids: number[], had: number[]) => ids.filter((one) => !had.includes(one));
  if (links.tags) {
    const ids = requireNamed(tradeTags, links.tags, "tag");
    const had = db.select({ id: tradeTagLinks.tagId }).from(tradeTagLinks).where(eq(tradeTagLinks.tradeId, tradeId)).all();
    shareWith(tradeTags, side, added(ids, had.map((row) => row.id)));
    db.delete(tradeTagLinks).where(eq(tradeTagLinks.tradeId, tradeId)).run();
    if (ids.length) db.insert(tradeTagLinks).values(ids.map((tagId) => ({ tradeId, tagId }))).run();
  }
  if (links.emotions) {
    const ids = requireNamed(emotions, links.emotions, "emotion");
    db.delete(tradeEmotions).where(eq(tradeEmotions.tradeId, tradeId)).run();
    if (ids.length) db.insert(tradeEmotions).values(ids.map((emotionId) => ({ tradeId, emotionId }))).run();
  }
  if (links.rules) {
    const ids = requireNamed(tradingRules, links.rules.map((r) => r.rule), "rule");
    const auto = db.select({ id: tradingRules.id, name: tradingRules.name }).from(tradingRules).where(isNotNull(tradingRules.auto)).all();
    const marksItself = auto.find((rule) => ids.includes(rule.id));
    if (marksItself) throw invalid(`“${marksItself.name}” marks itself from the setup's conditions, so it can't be marked by hand. Send conditions instead, and leave it out of rules.`);
    const results = new Map(links.rules.map((r) => [r.rule.toLowerCase(), r.result]));
    const had = db.select({ id: ruleResults.ruleId }).from(ruleResults).where(eq(ruleResults.tradeId, tradeId)).all();
    shareWith(tradingRules, side, added(ids, had.map((row) => row.id)));
    db.delete(ruleResults).where(and(eq(ruleResults.tradeId, tradeId), notInArray(ruleResults.ruleId, auto.map((rule) => rule.id)))).run();
    const values = ids.map((ruleId, i) => ({ tradeId, ruleId, result: results.get(links.rules![i].rule.toLowerCase()) ?? "followed" }));
    if (values.length) db.insert(ruleResults).values(values).run();
  }
}

/** The entry's columns: its time, or else noon of its day. */
function entryColumns(entryAt: Date | null, day: string): Pick<Trade, "entryAt" | "entryTimeKnown"> {
  return entryAt ? { entryAt, entryTimeKnown: true } : { entryAt: noonOf(day), entryTimeKnown: false };
}

/** Puts the trade back in Claude's queue: there's something new to look at. */
function requestReview(tradeId: number): void {
  requeueJobRow("review_trade", "trades", tradeId);
}

/** The columns of a new trade, from parsed input or an imported row. */
export type NewTrade = {
  source: (typeof LOGGED_SOURCES)[number];
  kind: TradeKind;
  accountId: number | null;
  instrument: string | null;
  direction: Direction | null;
  entryAt: Date;
  /** Left out: it's known. */
  entryTimeKnown?: boolean;
  exitAt: Date | null;
  entryPrice: string | null;
  exitPrice: string | null;
  stopPrice: string | null;
  targetPrice: string | null;
  worstPrice?: string | null;
  bestPrice?: string | null;
  size: string | null;
  pnlMinor: number | null;
  feesMinor: number;
  currency: string;
  importId?: number | null;
};

/** Inserts a trade and queues its review (§7: every new trade). Call inside a transaction. */
export function insertTrade(values: NewTrade, extra: { setup?: string | null; lesson?: string | null } & Links = {}): number {
  checkTimes({ entryTimeKnown: true, ...values });
  checkRange(values);
  if (values.accountId !== null) requireKind(values.kind, values.accountId);
  const currency = values.accountId ? accountCurrency(values.accountId) : values.currency;
  const row = getDb()
    .insert(trades)
    .values({
      ...values,
      ...withForexPnl({ ...values, currency }),
      instrument: values.instrument?.trim() ?? null,
      currency,
      setupId: setupIdFor(extra.setup ?? null, sideOf(values.source)),
      lesson: extra.lesson ?? null,
      dedupeKey: dedupeKey(values),
      heldNews: heldNewsOf({ entryTimeKnown: true, ...values }),
      nearNews: nearNewsOf({ entryTimeKnown: true, ...values }),
      updatedAt: new Date(),
    })
    .returning({ id: trades.id })
    .get();
  writeLinks(row.id, sideOf(values.source), extra);
  queueJobRow("review_trade", "trades", row.id);
  if (values.kind !== "backtest") dayChanged(tradingDay(values.entryAt), sideOf(values.source));
  return row.id;
}

/** images: screenshots uploaded in the app, before the trade existed. */
export function createTrade(input: TradeInput, images: NewImage[] = []): TradeView {
  return createParsedTrade(parseInput(tradeInput, input), images);
}

/** For callers that have parsed the input already: it holds dates and minor units, so it can't be parsed twice. */
export function createParsedTrade(data: z.output<typeof tradeInput>, images: NewImage[] = []): TradeView {
  const { source, kind = currentTradingMode(), accountId, day, currency, fees, planId, ...content } = data;
  if (images.length === 0 && !Object.values(content).some((value) => (Array.isArray(value) ? value.length > 0 : value != null))) {
    throw invalid("Fill in at least one thing, or add a screenshot.");
  }
  return getDb().transaction(() => {
    const planned = planId ? planAccount(planId, kind) : undefined;
    const tradeId = insertTrade(
      {
        source,
        kind,
        // A trade that brings its own currency has no account on purpose.
        accountId: accountId === undefined && planned !== undefined ? planned : currency ? (accountId ?? null) : accountFor(kind, source, accountId),
        instrument: data.instrument ?? null,
        direction: data.direction ?? null,
        ...entryColumns(data.entryAt ?? null, day ?? tradingDay(new Date())),
        exitAt: data.exitAt ?? null,
        entryPrice: data.entryPrice ?? null,
        exitPrice: data.exitPrice ?? null,
        stopPrice: data.stopPrice ?? null,
        targetPrice: data.targetPrice ?? null,
        worstPrice: data.worstPrice ?? null,
        bestPrice: data.bestPrice ?? null,
        size: data.size ?? null,
        pnlMinor: data.pnl ?? null,
        feesMinor: fees ?? 0,
        currency: currency ?? "USD",
      },
      { setup: data.setup, lesson: data.lesson, tags: data.tags, emotions: data.emotions, rules: data.rules },
    );
    if (data.comment) getDb().insert(tradeComments).values({ tradeId, body: data.comment }).run();
    attachImages({ tradeId }, images);
    // A field sent as empty was emptied on purpose; one left out comes from the plan.
    if (planId) linkNewTrade(planId, tradeId, HANDED_OVER.filter((field) => data[field] === null));
    // After the plan, which may bring the setup.
    if (data.conditions) {
      const saved = requireTradeRow(tradeId);
      markConditions(tradeId, saved.setupId, data.conditions);
      markAutoRules(tradeId, saved);
    }
    return getTrade(tradeId);
  });
}

export function updateTrade(input: TradeUpdate): TradeView {
  return updateParsedTrade(parseInput(tradeUpdate, input));
}

const factsOf = (row: Trade) => ({
  instrument: row.instrument,
  direction: row.direction,
  entryAt: row.entryTimeKnown ? row.entryAt.getTime() : null,
  exitAt: row.exitAt?.getTime() ?? null,
  entryPrice: row.entryPrice,
  exitPrice: row.exitPrice,
  stopPrice: row.stopPrice,
  targetPrice: row.targetPrice,
  worstPrice: row.worstPrice,
  bestPrice: row.bestPrice,
  size: row.size,
  pnl: row.pnlMinor,
  setup: row.setupId,
});

/** Egor's side of a Solana trade. The rest comes from the chain, and the next rebuild would undo a change to it. */
const SOLANA_FIELDS = new Set(["id", "stopPrice", "targetPrice", "setup", "tags", "emotions", "rules", "conditions", "lesson", "comment"]);

export function updateParsedTrade(input: z.output<typeof tradeUpdate>): TradeView {
  const fixed = Object.keys(defined(input)).find((field) => !SOLANA_FIELDS.has(field));
  if (fixed && requireTradeRow(input.id).source === "solana") throw invalid("A Solana trade's market, prices, size, times and fees come from the chain, so they can't be changed.");
  return applyUpdate(input);
}

function applyUpdate({ id: tradeId, setup, tags, emotions: feelings, rules, conditions, pnl, fees, comment, entryAt, day, ...rest }: z.output<typeof tradeUpdate>): TradeView {
  return getDb().transaction(() => {
    const row = requireTradeRow(tradeId);
    const patch = defined({ ...rest, pnlMinor: pnl, feesMinor: fees });
    // A worked-out P&L is worked out again: the prices, size or currency may have changed.
    const next: Trade = { ...row, ...(row.pnlAuto && { pnlMinor: null }), ...patch };
    if (day && !entryAt && entryAt !== null && row.entryTimeKnown) throw invalid("The entry time sets this trade's day.");
    if (entryAt !== undefined || day) Object.assign(next, entryColumns(entryAt ?? null, day ?? tradingDay(row.entryAt)));
    if (setup !== undefined) next.setupId = setupIdFor(setup, sideOf(row.source), row.setupId);
    if (next.accountId !== null && (patch.accountId || patch.kind)) requireKind(next.kind, next.accountId);
    if (patch.accountId) next.currency = accountCurrency(patch.accountId);
    else if (row.accountId && patch.accountId === undefined && patch.currency) throw invalid("The trade's account sets its currency.");
    const saved = writeTrade(next);
    const marks = marksAfterEdit(row.marks, factsOf(row), factsOf(saved));
    getDb().update(trades).set({ marks }).where(eq(trades.id, tradeId)).run();
    writeLinks(tradeId, sideOf(row.source), { tags, emotions: feelings, rules });
    if (conditions !== undefined) markConditions(tradeId, saved.setupId, conditions);
    if (conditions !== undefined || saved.setupId !== row.setupId) markAutoRules(tradeId, saved);
    if (comment) getDb().insert(tradeComments).values({ tradeId, body: comment }).run();
    const completed = missingDetails(row).length > 0 && missingDetails(saved).length === 0;
    if (completed || (isOpenTrade(row) && !isOpenTrade(saved))) requestReview(tradeId);
    return getTrade(tradeId);
  });
}

const takeAgainInput = z.strictObject({ id, answer: z.enum(["yes", "no"]).nullable() });

/** "Would you take this one again?", asked with the result out of sight. null takes the answer back. It's his view, not a fact of the trade, so no review is asked for. */
export function setTakeAgain(input: z.input<typeof takeAgainInput>): void {
  const { id: tradeId, answer } = parseInput(takeAgainInput, input);
  requireTradeRow(tradeId);
  getDb().update(trades).set({ takeAgain: answer }).where(eq(trades.id, tradeId)).run();
}

/** How far back the trade to look at again can be. */
const LOOK_BACK_DAYS = 7;
const MOST_LOOKS = 5;

/** The week's closed trades to look at again: the ones that broke a rule first, then the losses, the latest first in each. */
export function tradesToLookAt(kind: TradingMode, today: string): TradeView[] {
  const weight = ({ rules, outcome }: TradeRow) => (rules === "broken" ? 0 : outcome === "loss" ? 1 : 2);
  return listTrades({ from: addDays(today, -LOOK_BACK_DAYS), to: today, side: "futures_forex", kind, limit: 200 })
    .trades.filter((trade) => trade.netMinor !== null && trade.missing.length === 0)
    .map((trade, i) => ({ trade, i }))
    .sort((a, b) => weight(a.trade) - weight(b.trade) || a.i - b.i)
    .slice(0, MOST_LOOKS)
    .map(({ trade }) => getTrade(trade.id));
}

/** Removed in the app only (no hard deletes through the API). Its open review is closed. A Solana trade stays out of later syncs. */
export function deleteTrade(tradeId: number): void {
  getDb().transaction(() => {
    const { positionKey } = requireTradeRow(tradeId);
    if (positionKey) voidPosition(positionKey);
    getDb().update(trades).set({ deletedAt: new Date() }).where(eq(trades.id, tradeId)).run();
    unlinkTrade(tradeId);
    dismissOpenJobs("trades", tradeId, "The trade was removed.");
  });
}

export const commentInput = z.strictObject({ id, body: commentText });

/** A comment typed in the app. It asks for a review again; one Claude writes down through update_trade doesn't. */
export function addComment(input: z.input<typeof commentInput>): TradeView {
  const { id: tradeId, body } = parseInput(commentInput, input);
  return getDb().transaction(() => {
    requireTradeRow(tradeId);
    getDb().insert(tradeComments).values({ tradeId, body }).run();
    requestReview(tradeId);
    return getTrade(tradeId);
  });
}

export function addScreenshot(tradeId: number, image: NewImage): void {
  getDb().transaction(() => {
    requireTradeRow(tradeId);
    attachImages({ tradeId }, [image]);
    requestReview(tradeId);
  });
}

export const screenshotNoteInput = z.strictObject({ id, note: z.string().trim().max(500) });

/** Egor's comment on one screenshot of a trade, a plan, a session or a day. Empty clears it. App only. */
export function setScreenshotNote(input: z.input<typeof screenshotNoteInput>): void {
  const { id: screenshotId, note } = parseInput(screenshotNoteInput, input);
  getDb().transaction(() => {
    const row = getDb().select().from(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).get();
    if (!row) throw notFound("Unknown screenshot.");
    if ((row.note ?? "") === note) return;
    getDb().update(tradeScreenshots).set({ note: note || null }).where(eq(tradeScreenshots.id, screenshotId)).run();
    if (note) shotSaysMore(row);
  });
}

export const screenshotDrawingInput = z.strictObject({ id, drawing: drawingSchema });

/** What Egor drew on a screenshot, whole. Empty takes it all off. App only. */
export function setScreenshotDrawing(input: z.input<typeof screenshotDrawingInput>): void {
  const { id: screenshotId, drawing } = parseInput(screenshotDrawingInput, input);
  getDb().transaction(() => {
    const row = getDb().select().from(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).get();
    if (!row) throw notFound("Unknown screenshot.");
    getDb().update(tradeScreenshots).set({ drawing: drawing.length > 0 ? drawing : null }).where(eq(tradeScreenshots.id, screenshotId)).run();
    if (drawing.length > 0) shotSaysMore(row);
  });
}

/** Something was added to a screenshot, so what it belongs to is reviewed again. */
function shotSaysMore(row: typeof tradeScreenshots.$inferSelect): void {
  if (row.tradeId) requestReview(row.tradeId);
  else if (row.planId) planScreenshotNoted(row.planId);
  else if (row.dayId) requeueJobRow("review_day", "trading_days", row.dayId);
  else if (row.sessionId) {
    const session = getDb().select({ date: tradingSessions.date, side: tradingSessions.side }).from(tradingSessions).where(eq(tradingSessions.id, row.sessionId)).get()!;
    dayChanged(session.date, session.side);
  }
}

/** Removes a screenshot's row and returns its key, so the caller can delete the images. App only. */
export function removeScreenshot(screenshotId: number): { key: string } {
  const row = getDb().select().from(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).get();
  if (!row) throw notFound("Unknown screenshot.");
  if (row.planId) removePlanScreenshot(row.planId, screenshotId);
  else getDb().delete(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).run();
  forgetShot(row.key);
  return { key: row.key };
}

export const tradeFacts = z.strictObject(FACTS.trade).partial();

/**
 * Fills empty fields from a screenshot and marks them. Whatever Egor filled in, or took out after
 * Claude had filled it, stays as it is, and so does the trade's day. Returns the fields left alone.
 */
export function fillTrade(tradeId: number, given: z.output<typeof tradeFacts>): string[] {
  const row = requireTradeRow(tradeId);
  const { setup, pnl, entryAt, ...facts } = defined(given);
  const columns: Record<string, Partial<Trade>> = Object.fromEntries(Object.entries(facts).map(([field, value]) => [field, { [field]: value }]));
  if (pnl !== undefined) columns.pnl = { pnlMinor: pnl };
  if (entryAt) columns.entryAt = entryColumns(entryAt, tradingDay(entryAt));
  if (setup !== undefined) columns.setup = { setupId: idByName(setups, setup) ?? null };

  const current = factsOf(row);
  const taken = Object.keys(columns).filter((field) => {
    if (row.source === "solana" && !SOLANA_FIELDS.has(field)) return false;
    if (field === "entryAt" && tradingDay(entryAt!) !== tradingDay(row.entryAt)) return false;
    if (field === "setup" && columns.setup.setupId === null) return false;
    return fillable(field, current, row.marks);
  });
  if (taken.length) {
    const next: Trade = Object.assign({ ...row, ...(row.pnlAuto && { pnlMinor: null }) }, ...taken.map((field) => columns[field]));
    writeTrade({ ...next, marks: markFilled(row.marks, taken) });
  }
  return Object.keys(columns).filter((field) => !taken.includes(field));
}

/** Claude's review, stored apart from Egor's text. */
export function setCoach(tradeId: number, review: CoachInput, origin?: ReviewOrigin): TradeView {
  requireTradeRow(tradeId);
  getDb().update(trades).set({ coach: coachReview(review, origin) }).where(eq(trades.id, tradeId)).run();
  return getTrade(tradeId);
}

// Sessions -----------------------------------------------------------------------------------

/** Trades taken that day on one side, live or paper. A backtest happens on a past chart, not in the day's session. */
const inSession = ne(trades.kind, "backtest");

export function tradesOn(day: string, side: TradingSide): number {
  const { start, end } = dayBounds(day, day);
  return (
    getDb()
      .select({ n: sql<number>`count(*)` })
      .from(trades)
      .where(and(isNull(trades.deletedAt), inSession, onSide(side), gte(trades.entryAt, start), lt(trades.entryAt, end)))
      .get()?.n ?? 0
  );
}

function sessionView(date: string, side: TradingSide, row: TradingSession | undefined): SessionView {
  return {
    date,
    side,
    plan: row?.plan ?? null,
    bias: row?.bias ?? null,
    maxTrades: row?.maxTrades ?? null,
    mood: row?.mood ?? null,
    trades: tradesOn(date, side),
    screenshots: row ? screenshotsOf({ sessionId: row.id }) : [],
  };
}

export function getSession(date?: string, side: TradingSide = "futures_forex"): SessionView {
  const day = date ? parseInput(calendarDate, date) : tradingDay(new Date());
  return sessionView(day, side, getDb().select().from(tradingSessions).where(and(eq(tradingSessions.date, day), eq(tradingSessions.side, side))).get());
}

/** Starts or updates a trading day's session: plan, bias, max trades and the mood tap. images: uploaded in the app. */
export function startSession(input: SessionInput, images: NewImage[] = []): SessionView {
  const { date, side, ...fields } = parseInput(sessionInput, input);
  const day = date ?? tradingDay(new Date());
  const values = defined(fields);
  return getDb().transaction(() => {
    const row = getDb()
      .insert(tradingSessions)
      .values({ date: day, side, ...values, updatedAt: new Date() })
      .onConflictDoUpdate({ target: [tradingSessions.date, tradingSessions.side], set: { ...values, updatedAt: new Date() } })
      .returning()
      .get();
    attachImages({ sessionId: row.id }, images);
    if (images.length > 0) dayChanged(day, side);
    return sessionView(day, side, row);
  });
}

export type TradingToday = {
  /** The futures and forex side is in use: a trade, plan, session or wrap-up exists. The strip stays hidden until then. */
  active: boolean;
  /** The futures and forex market is shut today, and why. */
  closed: MarketClosed | null;
  session: SessionView;
  planDone: boolean;
  /** Net P&L of today's closed trades, live and paper apart, per currency. */
  net: { kind: TradeKind; currency: string; net: string; netMinor: number }[];
  /** Plans still watched or ordered, whatever their day. They never count as trades. */
  openPlans: PlanRow[];
  /** Today's Solana trades, and what the closed ones came to in lamports. Null on a day without any. */
  solana: { trades: number; netMinor: number | null } | null;
};

/** The cockpit's trading strip: futures and forex, with Solana apart from them. */
export function tradingToday(now = new Date()): TradingToday {
  const day = tradingDay(now);
  const session = getSession(day);
  const db = getDb();
  const active =
    session.trades > 0 ||
    !!db.select({ id: trades.id }).from(trades).where(and(isNull(trades.deletedAt), onSide("futures_forex"))).limit(1).get() ||
    anyPlans() ||
    !!db.select({ id: tradingSessions.id }).from(tradingSessions).where(eq(tradingSessions.side, "futures_forex")).limit(1).get() ||
    !!db.select({ id: tradingDays.id }).from(tradingDays).where(and(eq(tradingDays.side, "futures_forex"), eq(tradingDays.reviewOnly, false))).limit(1).get();
  const { start, end } = dayBounds(day, day);
  const nets = (side: TradingSide) => db
    .select({ kind: trades.kind, currency: trades.currency, net: sql<number>`sum(${trades.pnlMinor} - ${trades.feesMinor})` })
    .from(trades)
    .where(and(isNull(trades.deletedAt), inSession, isComplete, onSide(side), gte(trades.entryAt, start), lt(trades.entryAt, end), sql`${trades.pnlMinor} is not null`))
    .groupBy(trades.kind, trades.currency)
    .orderBy(asc(trades.kind), asc(trades.currency))
    .all();
  const onChain = tradesOn(day, "solana");
  return {
    active,
    closed: closedOn(day, "futures_forex"),
    session,
    planDone: !!session.plan,
    net: nets("futures_forex").map((n) => ({ kind: n.kind, currency: n.currency, net: minorToDecimal(n.net, n.currency), netMinor: n.net })),
    openPlans: openPlans(),
    solana: onChain === 0 ? null : { trades: onChain, netMinor: nets("solana")[0]?.net ?? null },
  };
}

// Stats --------------------------------------------------------------------------------------

export const statsFilter = z.strictObject({
  from: calendarDate.optional().describe("Default: 90 days ago."),
  to: calendarDate.optional().describe("Default: today."),
  source: z.enum(TRADE_SOURCES).optional(),
  side: tradeSide.optional(),
  kind: tradeKind.optional().describe("One kind at a time: practice never mixes with real money. Default: live if there are any in the range, else the kind with most trades."),
  accountId: id.optional(),
  tag: name.optional().describe("Only trades with this tag."),
  setup: name.optional().describe("Only trades of this setup."),
  currency: z.string().trim().toUpperCase().regex(CURRENCY_RE).optional().describe("Default: the currency most trades are in."),
});

export type StatsResult = { from: string; to: string; kind: TradeKind | null; kinds: TradeKind[]; currency: string | null; currencies: string[]; /** Trades left out because they need details. */ needDetails: number; stats: TradingStats; /** For stats in SOL. */ solana: (SolanaGroups & SolanaTotals) | null };

export function getTradingStats(input: z.input<typeof statsFilter> = {}): StatsResult {
  const filter = parseInput(statsFilter, input);
  const { from, to } = defaultRange(filter, 90);
  const { start, end } = dayBounds(from, to);
  const db = getDb();
  const matching = and(
    isNull(trades.deletedAt),
    gte(trades.entryAt, start),
    lt(trades.entryAt, end),
    filter.source ? eq(trades.source, filter.source) : undefined,
    filter.side ? onSide(filter.side) : undefined,
    filter.accountId ? eq(trades.accountId, filter.accountId) : undefined,
    filter.tag ? hasTag(filter.tag) : undefined,
    filter.setup ? eq(trades.setupId, idByName(setups, filter.setup) ?? -1) : undefined,
  );
  const inRange = and(matching, isComplete);
  const kinds = db.select({ kind: trades.kind }).from(trades).where(inRange).groupBy(trades.kind).orderBy(desc(sql`count(*)`)).all().map((k) => k.kind);
  const kind = filter.kind ?? (kinds.includes("live") ? "live" : (kinds[0] ?? null));
  const needDetails = db.select({ n: sql<number>`count(*)` }).from(trades).where(and(matching, sql`not (${isComplete})`, kind ? eq(trades.kind, kind) : undefined)).get()?.n ?? 0;
  const where = and(inRange, kind ? eq(trades.kind, kind) : undefined);
  const counts = db.select({ currency: trades.currency, n: sql<number>`count(*)` }).from(trades).where(where).groupBy(trades.currency).orderBy(desc(sql`count(*)`)).all();
  const currency = filter.currency ?? counts[0]?.currency ?? null;
  const rows = currency
    ? db.select({ trade: trades, setup: setups.name }).from(trades).leftJoin(setups, eq(setups.id, trades.setupId)).where(and(where, eq(trades.currency, currency))).all()
    : [];
  const ids = rows.map((r) => r.trade.id);
  const feelings = new Map<number, string[]>();
  if (ids.length) {
    for (const link of db
      .select({ tradeId: tradeEmotions.tradeId, name: emotions.name })
      .from(tradeEmotions)
      .innerJoin(emotions, eq(emotions.id, tradeEmotions.emotionId))
      .where(inArray(tradeEmotions.tradeId, ids))
      .all()) {
      feelings.set(link.tradeId, [...(feelings.get(link.tradeId) ?? []), link.name]);
    }
  }
  const broken = brokenRulesOf(ids);
  const ready = conditionsMet(ids);
  const marked = new Map<number, { name: string; polarity: TagPolarity }[]>();
  if (ids.length) {
    for (const { tradeId, ...tag } of db
      .select({ tradeId: tradeTagLinks.tradeId, name: tradeTags.name, polarity: tradeTags.polarity })
      .from(tradeTagLinks)
      .innerJoin(tradeTags, eq(tradeTags.id, tradeTagLinks.tagId))
      .where(inArray(tradeTagLinks.tradeId, ids))
      .all()) {
      marked.set(tradeId, [...(marked.get(tradeId) ?? []), tag]);
    }
  }
  const moods = new Map(
    db
      .select({ date: tradingSessions.date, side: tradingSessions.side, mood: tradingSessions.mood })
      .from(tradingSessions)
      .where(and(gte(tradingSessions.date, from), sql`${tradingSessions.date} <= ${to}`))
      .all()
      .map((s) => [`${s.side} ${s.date}`, s.mood]),
  );
  const facts = currency === SOL_CURRENCY ? solanaFacts(ids) : null;
  const counted = rows.map(({ trade, setup }) => ({
      id: trade.id,
      net: netMinor(trade.pnlMinor, trade.feesMinor),
      r: tradeR(trade),
      setup,
      name: tradeName(trade, "Trade"),
      broken: broken.get(trade.id) ?? null,
      entryAt: trade.entryAt,
      emotions: feelings.get(trade.id) ?? [],
      tags: marked.get(trade.id) ?? [],
      ready: ready.get(trade.id) ?? null,
      market: trade.source === "solana" ? null : trade.instrument,
      mood: trade.kind === "backtest" ? null : (moods.get(`${sideOf(trade.source)} ${tradingDay(trade.entryAt)}`) ?? null),
      pips: trade.source === "forex" ? (tradePips(trade)?.result ?? null) : null,
      ...(facts?.get(trade.id) ?? { outcome: null, holdSeconds: null, ageSeconds: null, venue: "unknown" as const, solIn: null }),
    }));
  const solana = facts && { ...solanaGroups(counted), ...solanaTotals(ids, { start, end }) };
  return { from, to, kind, kinds, currency, currencies: counts.map((c) => c.currency), needDetails, stats: tradingStats(counted), solana };
}

// Lists: accounts, setups, tags, emotions, rules -------------------------------------------------

export const LIST_KINDS = ["account", "instrument", "setup", "tag", "emotion", "rule"] as const;
export type ListKind = (typeof LIST_KINDS)[number];

/** side: the one half of the journal it is for. null: both. */
type Sided = { side: TradingSide | null };

export type TradingLists = {
  accounts: (Named & { source: (typeof LOGGED_SOURCES)[number]; currency: string; practice: boolean; /** The practice account a new paper trade goes to. */ active: boolean; /** Its rules look at open profit and loss. */ wantsRange: boolean; archived: boolean })[];
  /** What he trades on futures and forex. */
  instruments: (Named & { source: (typeof LOGGED_SOURCES)[number]; archived: boolean })[];
  setups: (Named & Sided & { /** How many conditions it has. */ conditions: number; archived: boolean })[];
  tags: (TagView & Sided & { archived: boolean })[];
  emotions: (Named & { archived: boolean })[];
  rules: (Named & Sided & { description: string | null; /** It marks itself. */ auto: boolean; archived: boolean })[];
};

/** What trades pick from. side: only what that half of the journal picks from. */
export function tradingLists(includeArchived = false, side?: TradingSide): TradingLists {
  const db = getDb();
  const live = <T extends { archived: boolean }>(rows: T[]) => (includeArchived ? rows : rows.filter((r) => !r.archived));
  const active = LOGGED_SOURCES.map(activePracticeId);
  const conditions = new Map(db.select({ setupId: setupConditions.setupId, n: sql<number>`count(*)` }).from(setupConditions).where(eq(setupConditions.archived, false)).groupBy(setupConditions.setupId).all().map((row) => [row.setupId, row.n]));
  const sided = <T extends Sided & { archived: boolean }>(rows: T[]) => live(side ? rows.filter((r) => r.side === null || r.side === side) : rows);
  return {
    accounts: live(db.select({ id: tradingAccounts.id, name: tradingAccounts.name, source: tradingAccounts.source, currency: tradingAccounts.currency, practice: tradingAccounts.practice, archived: tradingAccounts.archived }).from(tradingAccounts).orderBy(asc(tradingAccounts.name)).all()).map((account) => ({ ...account, active: active.includes(account.id), wantsRange: account.practice && seesOpenProfit(account.id) })),
    instruments: live(db.select({ id: tradingInstruments.id, name: tradingInstruments.name, source: tradingInstruments.source, archived: tradingInstruments.archived }).from(tradingInstruments).orderBy(asc(tradingInstruments.name)).all()),
    setups: sided(db.select({ id: setups.id, name: setups.name, side: setups.side, archived: setups.archived }).from(setups).orderBy(asc(setups.name)).all()).map((setup) => ({ ...setup, conditions: conditions.get(setup.id) ?? 0 })),
    tags: sided(db.select({ id: tradeTags.id, name: tradeTags.name, side: tradeTags.side, polarity: tradeTags.polarity, archived: tradeTags.archived }).from(tradeTags).orderBy(asc(tradeTags.id)).all()),
    emotions: live(db.select({ id: emotions.id, name: emotions.name, archived: emotions.archived }).from(emotions).orderBy(asc(emotions.id)).all()),
    rules: sided(db.select({ id: tradingRules.id, name: tradingRules.name, side: tradingRules.side, description: tradingRules.description, auto: tradingRules.auto, archived: tradingRules.archived }).from(tradingRules).orderBy(asc(tradingRules.id)).all()).map((rule) => ({ ...rule, auto: rule.auto !== null })),
  };
}

/** Always in capitals, so "gbpjpy" and "GBPJPY" are one. */
const instrumentName = z.string().trim().min(1, "Give the instrument a name.").max(40).transform((value) => value.toUpperCase());

export const listItemInput = z.strictObject({
  kind: z.enum(LIST_KINDS),
  name,
  polarity: z.enum(TAG_POLARITIES).optional().describe("Tags only."),
  source: z.enum(LOGGED_SOURCES).optional().describe("Accounts and instruments only. Default futures."),
  currency: typedCurrency.optional().describe("Accounts only. Default USD."),
  description: z.string().trim().max(300).optional().describe("Rules only."),
  side: z.enum(TRADING_SIDES).nullable().default(null).describe("Setups, tags and rules: the one half of the journal it's for. null: both."),
});

const TABLES = { account: tradingAccounts, instrument: tradingInstruments, setup: setups, tag: tradeTags, emotion: emotions, rule: tradingRules } as const;

export function addListItem(input: z.input<typeof listItemInput>): { kind: ListKind; id: number; name: string } {
  const { kind, polarity, source, currency, description, side, ...given } = parseInput(listItemInput, input);
  const value = kind === "instrument" ? parseInput(instrumentName, given.name) : given.name;
  const table = TABLES[kind];
  const known = getDb().select().from(table).where(sql`lower(${table.name}) = lower(${value})`).get();
  if (known) {
    // Archived before: adding it again brings it back.
    if (kind === "instrument" && known.archived) {
      getDb().update(tradingInstruments).set({ archived: false, source: source ?? "futures" }).where(eq(tradingInstruments.id, known.id)).run();
      return { kind, id: known.id, name: known.name };
    }
    // It's there for the other half of the journal, where he can't see it from here: now it's for both.
    if (isSided(kind) && "side" in known && known.side !== null && known.side !== side && !known.archived) {
      setListItemSide(kind, known.id, null);
      return { kind, id: known.id, name: known.name };
    }
    throw new ServiceError("conflict", `There's already one called “${value}”.`);
  }
  const db = getDb();
  let row: { id: number };
  switch (kind) {
    case "account":
      row = db.insert(tradingAccounts).values({ name: value, source: source ?? "futures", currency: currency ?? "USD" }).returning({ id: tradingAccounts.id }).get();
      break;
    case "instrument":
      row = db.insert(tradingInstruments).values({ name: value, source: source ?? "futures" }).returning({ id: tradingInstruments.id }).get();
      break;
    case "tag":
      if (!polarity) throw invalid("A tag needs a polarity: mistake or positive.");
      row = db.insert(tradeTags).values({ name: value, polarity, side }).returning({ id: tradeTags.id }).get();
      break;
    case "rule":
      row = db.insert(tradingRules).values({ name: value, description: description || null, side, createdAt: new Date() }).returning({ id: tradingRules.id }).get();
      break;
    case "setup":
      row = db.insert(setups).values({ name: value, side }).returning({ id: setups.id }).get();
      break;
    case "emotion":
      row = db.insert(emotions).values({ name: value }).returning({ id: emotions.id }).get();
      break;
  }
  return { kind, id: row.id, name: value };
}

/** Archive hides an item from pickers and keeps its history; unarchive brings it back. */
export function archiveListItem(kind: ListKind, itemId: number, archived: boolean): void {
  const table = TABLES[kind];
  const values = kind === "rule" ? { archived, archivedAt: archived ? new Date() : null } : { archived };
  const result = getDb().update(table).set(values).where(eq(table.id, itemId)).run();
  if (result.changes === 0) throw notFound("Unknown item.");
}

export const instrumentPatch = z.strictObject({
  id,
  name: instrumentName.optional().describe("A new name. Trades that have the old one keep it."),
  source: z.enum(LOGGED_SOURCES).optional().describe("The market it's traded on."),
  archived: z.boolean().optional().describe("true takes it out of the pickers, false puts it back."),
});

/** Changes one of the instruments on the list. Fields left out stay as they are. */
export function updateInstrument(input: z.input<typeof instrumentPatch>): TradingLists["instruments"][number] {
  const { id: instrumentId, ...changes } = defined(parseInput(instrumentPatch, input));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const db = getDb();
  if (changes.name) {
    const taken = db.select({ id: tradingInstruments.id }).from(tradingInstruments).where(and(eq(tradingInstruments.name, changes.name), ne(tradingInstruments.id, instrumentId))).get();
    if (taken) throw new ServiceError("conflict", `There's already one called “${changes.name}”.`);
  }
  const row = db.update(tradingInstruments).set(changes).where(eq(tradingInstruments.id, instrumentId)).returning().get();
  if (!row) throw notFound("Unknown instrument.");
  return { id: row.id, name: row.name, source: row.source, archived: row.archived };
}

const SIDED = { setup: setups, tag: tradeTags, rule: tradingRules } as const;
export type SidedKind = keyof typeof SIDED;
const isSided = (kind: ListKind): kind is SidedKind => kind in SIDED;

/** Which half of the journal picks from it, null for both. Trades that have it keep it. */
export function setListItemSide(kind: SidedKind, itemId: number, side: TradingSide | null): void {
  const table = SIDED[kind];
  if (getDb().update(table).set({ side }).where(eq(table.id, itemId)).run().changes === 0) throw notFound("Unknown item.");
}
