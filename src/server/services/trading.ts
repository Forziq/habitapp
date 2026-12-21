// The trading journal (§6): trades for every source, their tags, emotions, rules, comments and
// screenshots, the day's session (plan and mood tap), and the lists they pick from.
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import {
  aiJobs,
  emotions,
  ruleResults,
  settings,
  setups,
  tradeComments,
  tradeEmotions,
  tradeScreenshots,
  tradeTagLinks,
  tradeTags,
  trades,
  tradingAccounts,
  tradingRules,
  tradingSessions,
  type Trade,
  type TradingSession,
} from "@/db/schema";
import { OPEN_STATUSES } from "@/lib/ai-queue";
import { forexPnl, tradePips, type Pips } from "@/lib/forex";
import { addDays, appDayRange, dayFor, dublinParts, TIME_ZONE } from "@/lib/day";
import { dedupeKey, parseDateTime } from "@/lib/trade-csv";
import {
  BIASES,
  CURRENCY_RE,
  DIRECTIONS,
  LOGGED_SOURCES,
  RULE_RESULTS,
  TAG_POLARITIES,
  TRADE_KINDS,
  TRADE_SOURCES,
  minorToDecimal,
  netMinor,
  outcomeOf,
  parseDecimal,
  toMinor,
  tradeR,
  tradingStats,
  type Bias,
  type Direction,
  type Outcome,
  type RuleResult,
  type TagPolarity,
  type TradeKind,
  type TradeSource,
  type TradingStats,
} from "@/lib/trading";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { dismissOpenJobs, queueJobRow, requeueJobRow } from "./ai-queue-rows";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { calendarDate, defined, id } from "./validation";

const DEFAULT_DAY_END_HOUR = 4;
const NAME_MAX = 60;
const TEXT_MAX = 4000;

function dayEndHour(): number {
  return getDb().select({ dayEndHour: settings.dayEndHour }).from(settings).get()?.dayEndHour ?? DEFAULT_DAY_END_HOUR;
}

/** The app day a trade belongs to: the day of its entry, ending at the day-end hour. */
export function tradingDay(at: Date): string {
  return dayFor(at, dayEndHour());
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

const price = (what: string) => decimalText(what).refine((d) => !d.startsWith("-") && Number(d) > 0, `${what} must be above 0.`);

const money = (what: string) => decimalText(what).transform((d) => toMinor(d));

const instant = (what: string) =>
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

const name = z.string().trim().min(1).max(NAME_MAX);

export const ruleMark = z.strictObject({ rule: name.describe("The rule's name."), result: z.enum(RULE_RESULTS) });

const commentText = z.string().trim().min(1).max(TEXT_MAX);

const tradeKind = z.enum(TRADE_KINDS);

const tradeShape = {
  source: z.enum(LOGGED_SOURCES),
  kind: tradeKind.describe("live: real money. paper: a demo account in real time. backtest: practice on past charts, with the chart's times."),
  accountId: id.nullable().describe("A trading account (list_trading_lists). Its currency is the trade's."),
  instrument: z.string().trim().min(1).max(40).describe("e.g. MES, NQ 03-27, EURUSD."),
  direction: z.enum(DIRECTIONS),
  entryAt: instant("Entry time"),
  exitAt: instant("Exit time").nullable().describe("Null or left out while the trade is open."),
  entryPrice: price("Entry price").describe("A decimal, as text."),
  exitPrice: price("Exit price").nullable(),
  stopPrice: price("Stop").nullable().describe("Where the stop was. R is worked out from it."),
  targetPrice: price("Target").nullable(),
  size: price("Size").describe("Contracts for futures, lots for forex (0.10 is a mini lot)."),
  pnl: money("P&L").nullable().describe("P&L before fees in the account's currency, e.g. \"125.50\" or \"-40\". Null while open. Left out for a closed forex trade, it's worked out from the prices when the pair has the account's currency in it."),
  fees: money("Fees").describe("Commission and other costs, as a positive amount."),
  currency: z.string().trim().toUpperCase().regex(CURRENCY_RE, "Use a 3-letter currency code.").describe("Only without an account. Default USD."),
  setup: name.nullable().describe("The setup's name; a new name adds it."),
  tags: z.array(name).max(20).describe("Mistake or positive tag names, from list_trading_lists."),
  emotions: z.array(name).max(10).describe("Emotion names, from list_trading_lists."),
  rules: z.array(ruleMark).max(30).describe("Rules marked followed or broken. Replaces the marks."),
  lesson: z.string().trim().max(500).nullable(),
};

export const tradeInput = z.strictObject({
  ...tradeShape,
  source: tradeShape.source.default("futures"),
  kind: tradeShape.kind.default("live"),
  accountId: tradeShape.accountId.optional(),
  exitAt: tradeShape.exitAt.optional(),
  exitPrice: tradeShape.exitPrice.optional(),
  stopPrice: tradeShape.stopPrice.optional(),
  targetPrice: tradeShape.targetPrice.optional(),
  pnl: tradeShape.pnl.optional(),
  fees: tradeShape.fees.optional(),
  currency: tradeShape.currency.optional(),
  setup: tradeShape.setup.optional(),
  tags: tradeShape.tags.optional(),
  emotions: tradeShape.emotions.optional(),
  rules: tradeShape.rules.optional(),
  lesson: tradeShape.lesson.optional(),
  comment: commentText.optional().describe("Egor's comment, in his words."),
});
export type TradeInput = z.input<typeof tradeInput>;

export const tradeUpdate = z.strictObject(tradeShape).partial().extend({ id, comment: commentText.optional().describe("Adds a comment, in Egor's words.") });
export type TradeUpdate = z.input<typeof tradeUpdate>;

export const tradeFilter = z.strictObject({
  from: calendarDate.optional().describe("First day (app days, by entry). Default: 30 days ago."),
  to: calendarDate.optional().describe("Last day. Default: today."),
  source: z.enum(TRADE_SOURCES).optional(),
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

export type Named = { id: number; name: string };
export type TagView = Named & { polarity: TagPolarity };

export type TradeView = {
  id: number;
  source: TradeSource;
  kind: TradeKind;
  account: (Named & { currency: string }) | null;
  instrument: string;
  direction: Direction;
  entryAt: string;
  exitAt: string | null;
  /** The app day of the entry, and Dublin wall-clock times. */
  day: string;
  entryTime: string;
  exitTime: string | null;
  entryPrice: string;
  exitPrice: string | null;
  stopPrice: string | null;
  targetPrice: string | null;
  size: string;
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
  r: number | null;
  outcome: Outcome | null;
  setup: Named | null;
  tags: TagView[];
  emotions: Named[];
  rules: (Named & { result: RuleResult })[];
  lesson: string | null;
  comments: { id: number; body: string; createdAt: string }[];
  /** thumb and full are signed links on this site, valid for about 10 minutes. */
  screenshots: ({ id: number; key: string; width: number; height: number; note: string | null } & ImageLinks)[];
  /** Claude's review, kept apart from Egor's words. */
  claude: { notes: string | null; flags: string[]; addition: string | null; reviewedAt: string } | null;
  reviewQueued: boolean;
  importId: number | null;
  createdAt: string;
};

export type TradeRow = Pick<
  TradeView,
  "id" | "source" | "kind" | "instrument" | "direction" | "day" | "entryTime" | "currency" | "net" | "netMinor" | "r" | "outcome" | "reviewQueued"
> & { open: boolean; pips: number | null; setup: string | null; screenshots: number; reviewed: boolean };

export type SessionView = {
  date: string;
  plan: string | null;
  bias: Bias | null;
  maxTrades: number | null;
  mood: number | null;
  trades: number;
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

function openReviews(ids: number[]): Set<number> {
  if (ids.length === 0) return new Set();
  const rows = getDb()
    .select({ targetId: aiJobs.targetId })
    .from(aiJobs)
    .where(and(inArray(aiJobs.status, OPEN_STATUSES), eq(aiJobs.type, "review_trade"), inArray(aiJobs.targetId, ids)))
    .all();
  return new Set(rows.map((r) => r.targetId));
}

function numbers(row: Trade) {
  const net = netMinor(row.pnlMinor, row.feesMinor);
  return {
    pnl: row.pnlMinor === null ? null : minorToDecimal(row.pnlMinor),
    fees: minorToDecimal(row.feesMinor),
    net: net === null ? null : minorToDecimal(net),
    netMinor: net,
    r: tradeR(row),
    pips: row.source === "forex" ? tradePips(row) : null,
    outcome: net === null ? null : outcomeOf(net),
  };
}

export function getTrade(tradeId: number): TradeView {
  const db = getDb();
  const row = requireTradeRow(tradeId);
  const account = row.accountId
    ? (db.select({ id: tradingAccounts.id, name: tradingAccounts.name, currency: tradingAccounts.currency }).from(tradingAccounts).where(eq(tradingAccounts.id, row.accountId)).get() ?? null)
    : null;
  const setup = row.setupId ? (db.select({ id: setups.id, name: setups.name }).from(setups).where(eq(setups.id, row.setupId)).get() ?? null) : null;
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
    .select({ id: tradingRules.id, name: tradingRules.name, result: ruleResults.result })
    .from(ruleResults)
    .innerJoin(tradingRules, eq(tradingRules.id, ruleResults.ruleId))
    .where(eq(ruleResults.tradeId, tradeId))
    .orderBy(asc(tradingRules.name))
    .all();
  const comments = db
    .select()
    .from(tradeComments)
    .where(eq(tradeComments.tradeId, tradeId))
    .orderBy(asc(tradeComments.id))
    .all()
    .map((c) => ({ id: c.id, body: c.body, createdAt: c.createdAt.toISOString() }));
  const screenshots = db
    .select({ id: tradeScreenshots.id, key: tradeScreenshots.key, width: tradeScreenshots.width, height: tradeScreenshots.height, note: tradeScreenshots.note })
    .from(tradeScreenshots)
    .where(eq(tradeScreenshots.tradeId, tradeId))
    .orderBy(asc(tradeScreenshots.id))
    .all()
    .map((shot) => ({ ...shot, ...imageLinks(shot.key) }));
  return {
    id: row.id,
    source: row.source,
    kind: row.kind,
    account,
    instrument: row.instrument,
    direction: row.direction,
    entryAt: row.entryAt.toISOString(),
    exitAt: row.exitAt?.toISOString() ?? null,
    day: tradingDay(row.entryAt),
    entryTime: hhmm(row.entryAt),
    exitTime: row.exitAt ? hhmm(row.exitAt) : null,
    entryPrice: row.entryPrice,
    exitPrice: row.exitPrice,
    stopPrice: row.stopPrice,
    targetPrice: row.targetPrice,
    size: row.size,
    currency: row.currency,
    ...numbers(row),
    pnlAuto: row.pnlAuto,
    setup,
    tags,
    emotions: feelings,
    rules,
    lesson: row.lesson,
    comments,
    screenshots,
    claude: row.claudeReviewedAt
      ? { notes: row.claudeNotes, flags: row.claudeFlags ?? [], addition: row.claudeAddition, reviewedAt: row.claudeReviewedAt.toISOString() }
      : null,
    reviewQueued: openReviews([row.id]).has(row.id),
    importId: row.importId,
    createdAt: row.createdAt.toISOString(),
  };
}

function dayBounds(from: string, to: string): { start: Date; end: Date } {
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

function idByName<T extends typeof setups | typeof tradeTags | typeof emotions | typeof tradingRules>(table: T, value: string): number | undefined {
  return getDb()
    .select({ id: table.id })
    .from(table)
    .where(sql`lower(${table.name}) = lower(${value})`)
    .get()?.id;
}

/** Trades, newest first, as compact rows. */
export function listTrades(input: TradeFilter = {}): { trades: TradeRow[]; from: string; to: string; next: number | null } {
  const filter = parseInput(tradeFilter, input);
  const { from, to } = defaultRange(filter);
  const { start, end } = dayBounds(from, to);
  const limit = filter.limit ?? 50;
  const where: (SQL | undefined)[] = [isNull(trades.deletedAt), gte(trades.entryAt, start), lt(trades.entryAt, end)];
  if (filter.source) where.push(eq(trades.source, filter.source));
  if (filter.kind) where.push(eq(trades.kind, filter.kind));
  if (filter.accountId) where.push(eq(trades.accountId, filter.accountId));
  if (filter.before) {
    // Newest first by entry, so the next page starts after that trade's entry, not after its id.
    const last = getDb().select({ entryAt: trades.entryAt }).from(trades).where(eq(trades.id, filter.before)).get();
    if (!last) throw notFound("Unknown trade.");
    where.push(or(lt(trades.entryAt, last.entryAt), and(eq(trades.entryAt, last.entryAt), lt(trades.id, filter.before))));
  }
  if (filter.setup) where.push(eq(trades.setupId, idByName(setups, filter.setup) ?? -1));
  if (filter.tag) {
    const tagId = idByName(tradeTags, filter.tag) ?? -1;
    where.push(inArray(trades.id, getDb().select({ id: tradeTagLinks.tradeId }).from(tradeTagLinks).where(eq(tradeTagLinks.tagId, tagId))));
  }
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
  const shots = new Map(
    ids.length
      ? db
          .select({ tradeId: tradeScreenshots.tradeId, n: sql<number>`count(*)` })
          .from(tradeScreenshots)
          .where(inArray(tradeScreenshots.tradeId, ids))
          .groupBy(tradeScreenshots.tradeId)
          .all()
          .map((r) => [r.tradeId, r.n])
      : [],
  );
  const queued = openReviews(ids);
  return {
    from,
    to,
    next: rows.length > limit ? page[page.length - 1].trade.id : null,
    trades: page.map(({ trade, setup }) => {
      const { net, netMinor: minor, r, outcome, pips } = numbers(trade);
      return {
        id: trade.id,
        source: trade.source,
        kind: trade.kind,
        open: trade.exitAt === null,
        instrument: trade.instrument,
        direction: trade.direction,
        day: tradingDay(trade.entryAt),
        entryTime: hhmm(trade.entryAt),
        currency: trade.currency,
        net,
        netMinor: minor,
        r,
        pips: pips?.result ?? null,
        outcome,
        setup,
        screenshots: shots.get(trade.id) ?? 0,
        reviewed: trade.claudeReviewedAt !== null,
        reviewQueued: queued.has(trade.id),
      };
    }),
  };
}

// Writing trades -----------------------------------------------------------------------------

function requireNamed<T extends typeof tradeTags | typeof emotions | typeof tradingRules>(table: T, names: string[], what: string): number[] {
  return [...new Set(names.map((n) => n.toLowerCase()))].map((lower) => {
    const found = idByName(table, lower);
    if (!found) throw invalid(`Unknown ${what} “${names.find((n) => n.toLowerCase() === lower)}”. See list_trading_lists.`);
    return found;
  });
}

function setupId(value: string | null): number | null {
  if (value === null) return null;
  return idByName(setups, value) ?? getDb().insert(setups).values({ name: value }).returning({ id: setups.id }).get().id;
}

function accountCurrency(accountId: number): string {
  const account = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!account) throw notFound("Unknown trading account.");
  return account.currency;
}

type Links = { tags?: string[]; emotions?: string[]; rules?: { rule: string; result: RuleResult }[] };

function writeLinks(tradeId: number, links: Links): void {
  const db = getDb();
  if (links.tags) {
    const ids = requireNamed(tradeTags, links.tags, "tag");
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
    const results = new Map(links.rules.map((r) => [r.rule.toLowerCase(), r.result]));
    db.delete(ruleResults).where(eq(ruleResults.tradeId, tradeId)).run();
    const values = ids.map((ruleId, i) => ({ tradeId, ruleId, result: results.get(links.rules![i].rule.toLowerCase()) ?? "followed" }));
    if (values.length) db.insert(ruleResults).values(values).run();
  }
}

function checkTimes(entryAt: Date, exitAt: Date | null, exitPrice: string | null): void {
  if (exitAt && exitAt.getTime() < entryAt.getTime()) throw invalid("The exit is before the entry.");
  if (!exitAt && exitPrice !== null) throw invalid("An exit price needs an exit time.");
  if (entryAt.getTime() > Date.now() + 60_000) throw invalid("The entry is in the future.");
}

/** A closed forex trade without a P&L gets one from its prices, when that can be known. */
function withForexPnl(trade: Pick<Trade, "source" | "instrument" | "direction" | "entryPrice" | "exitPrice" | "size" | "currency" | "pnlMinor">) {
  if (trade.pnlMinor !== null || trade.source !== "forex") return { pnlMinor: trade.pnlMinor, pnlAuto: false };
  const pnlMinor = forexPnl(trade);
  return { pnlMinor, pnlAuto: pnlMinor !== null };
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
  instrument: string;
  direction: Direction;
  entryAt: Date;
  exitAt: Date | null;
  entryPrice: string;
  exitPrice: string | null;
  stopPrice: string | null;
  targetPrice: string | null;
  size: string;
  pnlMinor: number | null;
  feesMinor: number;
  currency: string;
  importId?: number | null;
};

/** Inserts a trade and queues its review (§7: every new trade). Call inside a transaction. */
export function insertTrade(values: NewTrade, extra: { setup?: string | null; lesson?: string | null } & Links = {}): number {
  checkTimes(values.entryAt, values.exitAt, values.exitPrice);
  const currency = values.accountId ? accountCurrency(values.accountId) : values.currency;
  const row = getDb()
    .insert(trades)
    .values({
      ...values,
      ...withForexPnl({ ...values, currency }),
      instrument: values.instrument.trim(),
      currency,
      setupId: extra.setup === undefined ? null : setupId(extra.setup),
      lesson: extra.lesson ?? null,
      dedupeKey: dedupeKey(values),
      updatedAt: new Date(),
    })
    .returning({ id: trades.id })
    .get();
  writeLinks(row.id, extra);
  queueJobRow("review_trade", "trades", row.id);
  return row.id;
}

export function createTrade(input: TradeInput): TradeView {
  return createParsedTrade(parseInput(tradeInput, input));
}

/** For callers that have parsed the input already: it holds dates and minor units, so it can't be parsed twice. */
export function createParsedTrade(data: z.output<typeof tradeInput>): TradeView {
  return getDb().transaction(() => {
    const tradeId = insertTrade(
      {
        source: data.source,
        kind: data.kind,
        accountId: data.accountId ?? null,
        instrument: data.instrument,
        direction: data.direction,
        entryAt: data.entryAt,
        exitAt: data.exitAt ?? null,
        entryPrice: data.entryPrice,
        exitPrice: data.exitPrice ?? null,
        stopPrice: data.stopPrice ?? null,
        targetPrice: data.targetPrice ?? null,
        size: data.size,
        pnlMinor: data.pnl ?? null,
        feesMinor: data.fees ?? 0,
        currency: data.currency ?? "USD",
      },
      { setup: data.setup, lesson: data.lesson, tags: data.tags, emotions: data.emotions, rules: data.rules },
    );
    if (data.comment) getDb().insert(tradeComments).values({ tradeId, body: data.comment }).run();
    return getTrade(tradeId);
  });
}

export function updateTrade(input: TradeUpdate): TradeView {
  return updateParsedTrade(parseInput(tradeUpdate, input));
}

export function updateParsedTrade({ id: tradeId, setup, tags, emotions: feelings, rules, pnl, fees, comment, ...rest }: z.output<typeof tradeUpdate>): TradeView {
  return getDb().transaction(() => {
    const row = requireTradeRow(tradeId);
    const patch = defined({ ...rest, pnlMinor: pnl, feesMinor: fees });
    // A worked-out P&L is worked out again: the prices, size or currency may have changed.
    const next = { ...row, ...(row.pnlAuto && { pnlMinor: null }), ...patch };
    checkTimes(next.entryAt, next.exitAt, next.exitPrice);
    if (patch.accountId) next.currency = accountCurrency(patch.accountId);
    else if (row.accountId && patch.accountId === undefined && patch.currency) throw invalid("The trade's account sets its currency.");
    getDb()
      .update(trades)
      .set({
        ...patch,
        ...withForexPnl(next),
        currency: next.currency,
        ...(setup === undefined ? {} : { setupId: setupId(setup) }),
        dedupeKey: dedupeKey(next),
        updatedAt: new Date(),
      })
      .where(eq(trades.id, tradeId))
      .run();
    writeLinks(tradeId, { tags, emotions: feelings, rules });
    if (comment) getDb().insert(tradeComments).values({ tradeId, body: comment }).run();
    if (row.exitAt === null && next.exitAt !== null) requestReview(tradeId);
    return getTrade(tradeId);
  });
}

/** Removed in the app only (no hard deletes through the API). Its open review is closed. */
export function deleteTrade(tradeId: number): void {
  getDb().transaction(() => {
    requireTradeRow(tradeId);
    getDb().update(trades).set({ deletedAt: new Date() }).where(eq(trades.id, tradeId)).run();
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

export function addScreenshot(tradeId: number, image: { key: string; width: number; height: number }): void {
  getDb().transaction(() => {
    requireTradeRow(tradeId);
    getDb().insert(tradeScreenshots).values({ tradeId, ...image }).run();
    requestReview(tradeId);
  });
}

export const screenshotNoteInput = z.strictObject({ id, note: z.string().trim().max(500) });

/** Egor's comment on one screenshot. Empty clears it. App only. */
export function setScreenshotNote(input: z.input<typeof screenshotNoteInput>): void {
  const { id: screenshotId, note } = parseInput(screenshotNoteInput, input);
  getDb().transaction(() => {
    const row = getDb().select().from(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).get();
    if (!row) throw notFound("Unknown screenshot.");
    if ((row.note ?? "") === note) return;
    getDb().update(tradeScreenshots).set({ note: note || null }).where(eq(tradeScreenshots.id, screenshotId)).run();
    if (note) requestReview(row.tradeId);
  });
}

/** Removes a screenshot's row and returns its key, so the caller can delete the images. App only. */
export function removeScreenshot(screenshotId: number): { tradeId: number; key: string } {
  const row = getDb().select().from(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).get();
  if (!row) throw notFound("Unknown screenshot.");
  getDb().delete(tradeScreenshots).where(eq(tradeScreenshots.id, screenshotId)).run();
  return { tradeId: row.tradeId, key: row.key };
}

export const reviewInput = z.object({
  claudeNotes: z.string().trim().min(1).max(TEXT_MAX).optional().describe("review_trade: the review, a few short paragraphs."),
  claudeFlags: z.array(z.string().trim().min(1).max(200)).max(10).optional().describe("review_trade: short factual problems."),
  claudeAddition: z.string().trim().min(1).max(1000).optional().describe("review_trade: facts worth adding to the trade's description."),
});

/** Claude's review, stored apart from Egor's text. */
export function setReview(tradeId: number, review: z.output<typeof reviewInput>): TradeView {
  if (!review.claudeNotes && !review.claudeFlags?.length) throw invalid("A review_trade job needs claudeNotes or claudeFlags.");
  requireTradeRow(tradeId);
  getDb()
    .update(trades)
    .set({
      claudeNotes: review.claudeNotes ?? null,
      claudeFlags: review.claudeFlags ?? [],
      claudeAddition: review.claudeAddition ?? null,
      claudeReviewedAt: new Date(),
    })
    .where(eq(trades.id, tradeId))
    .run();
  return getTrade(tradeId);
}

// Sessions -----------------------------------------------------------------------------------

/** Trades taken that day, live or paper. A backtest happens on a past chart, not in the day's session. */
const inSession = ne(trades.kind, "backtest");

function tradesOn(day: string): number {
  const { start, end } = dayBounds(day, day);
  return (
    getDb()
      .select({ n: sql<number>`count(*)` })
      .from(trades)
      .where(and(isNull(trades.deletedAt), inSession, gte(trades.entryAt, start), lt(trades.entryAt, end)))
      .get()?.n ?? 0
  );
}

function sessionView(date: string, row: TradingSession | undefined): SessionView {
  return {
    date,
    plan: row?.plan ?? null,
    bias: row?.bias ?? null,
    maxTrades: row?.maxTrades ?? null,
    mood: row?.mood ?? null,
    trades: tradesOn(date),
  };
}

export function getSession(date?: string): SessionView {
  const day = date ? parseInput(calendarDate, date) : tradingDay(new Date());
  return sessionView(day, getDb().select().from(tradingSessions).where(eq(tradingSessions.date, day)).get());
}

/** Starts or updates a trading day's session: plan, bias, max trades and the mood tap. */
export function startSession(input: SessionInput): SessionView {
  const { date, ...fields } = parseInput(sessionInput, input);
  const day = date ?? tradingDay(new Date());
  const values = defined(fields);
  const row = getDb()
    .insert(tradingSessions)
    .values({ date: day, ...values, updatedAt: new Date() })
    .onConflictDoUpdate({ target: tradingSessions.date, set: { ...values, updatedAt: new Date() } })
    .returning()
    .get();
  return sessionView(day, row);
}

export type TradingToday = {
  /** The journal is in use: a trade or session exists. The strip stays hidden until then. */
  active: boolean;
  session: SessionView;
  planDone: boolean;
  /** Net P&L of today's closed trades, live and paper apart, per currency. */
  net: { kind: TradeKind; currency: string; net: string }[];
};

/** The trading strip on Today (and the cockpit in phase 20). */
export function tradingToday(now = new Date()): TradingToday {
  const day = tradingDay(now);
  const session = getSession(day);
  const db = getDb();
  const active =
    session.trades > 0 ||
    !!db.select({ id: trades.id }).from(trades).where(isNull(trades.deletedAt)).limit(1).get() ||
    !!db.select({ id: tradingSessions.id }).from(tradingSessions).limit(1).get();
  const { start, end } = dayBounds(day, day);
  const nets = db
    .select({ kind: trades.kind, currency: trades.currency, net: sql<number>`sum(${trades.pnlMinor} - ${trades.feesMinor})` })
    .from(trades)
    .where(and(isNull(trades.deletedAt), inSession, gte(trades.entryAt, start), lt(trades.entryAt, end), sql`${trades.pnlMinor} is not null`))
    .groupBy(trades.kind, trades.currency)
    .orderBy(asc(trades.kind), asc(trades.currency))
    .all();
  return {
    active,
    session,
    planDone: !!session.plan,
    net: nets.map((n) => ({ kind: n.kind, currency: n.currency, net: minorToDecimal(n.net) })),
  };
}

// Stats --------------------------------------------------------------------------------------

export const statsFilter = z.strictObject({
  from: calendarDate.optional().describe("Default: 90 days ago."),
  to: calendarDate.optional().describe("Default: today."),
  source: z.enum(TRADE_SOURCES).optional(),
  kind: tradeKind.optional().describe("One kind at a time: practice never mixes with real money. Default: live if there are any in the range, else the kind with most trades."),
  accountId: id.optional(),
  currency: z.string().trim().toUpperCase().regex(CURRENCY_RE).optional().describe("Default: the currency most trades are in."),
});

export type StatsResult = { from: string; to: string; kind: TradeKind | null; kinds: TradeKind[]; currency: string | null; currencies: string[]; stats: TradingStats };

export function getTradingStats(input: z.input<typeof statsFilter> = {}): StatsResult {
  const filter = parseInput(statsFilter, input);
  const { from, to } = defaultRange(filter, 90);
  const { start, end } = dayBounds(from, to);
  const db = getDb();
  const inRange = and(
    isNull(trades.deletedAt),
    gte(trades.entryAt, start),
    lt(trades.entryAt, end),
    filter.source ? eq(trades.source, filter.source) : undefined,
    filter.accountId ? eq(trades.accountId, filter.accountId) : undefined,
  );
  const kinds = db.select({ kind: trades.kind }).from(trades).where(inRange).groupBy(trades.kind).orderBy(desc(sql`count(*)`)).all().map((k) => k.kind);
  const kind = filter.kind ?? (kinds.includes("live") ? "live" : (kinds[0] ?? null));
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
  const moods = new Map(
    db
      .select({ date: tradingSessions.date, mood: tradingSessions.mood })
      .from(tradingSessions)
      .where(and(gte(tradingSessions.date, from), sql`${tradingSessions.date} <= ${to}`))
      .all()
      .map((s) => [s.date, s.mood]),
  );
  const stats = tradingStats(
    rows.map(({ trade, setup }) => ({
      net: netMinor(trade.pnlMinor, trade.feesMinor),
      r: tradeR(trade),
      setup,
      entryAt: trade.entryAt,
      emotions: feelings.get(trade.id) ?? [],
      mood: trade.kind === "backtest" ? null : (moods.get(tradingDay(trade.entryAt)) ?? null),
      pips: trade.source === "forex" ? (tradePips(trade)?.result ?? null) : null,
    })),
  );
  return { from, to, kind, kinds, currency, currencies: counts.map((c) => c.currency), stats };
}

// Lists: accounts, setups, tags, emotions, rules -------------------------------------------------

export const LIST_KINDS = ["account", "setup", "tag", "emotion", "rule"] as const;
export type ListKind = (typeof LIST_KINDS)[number];

export type TradingLists = {
  accounts: (Named & { source: (typeof LOGGED_SOURCES)[number]; currency: string; archived: boolean })[];
  setups: (Named & { archived: boolean })[];
  tags: (TagView & { archived: boolean })[];
  emotions: (Named & { archived: boolean })[];
  rules: (Named & { description: string | null; archived: boolean })[];
};

export function tradingLists(includeArchived = false): TradingLists {
  const db = getDb();
  const live = <T extends { archived: boolean }>(rows: T[]) => (includeArchived ? rows : rows.filter((r) => !r.archived));
  return {
    accounts: live(db.select({ id: tradingAccounts.id, name: tradingAccounts.name, source: tradingAccounts.source, currency: tradingAccounts.currency, archived: tradingAccounts.archived }).from(tradingAccounts).orderBy(asc(tradingAccounts.name)).all()),
    setups: live(db.select({ id: setups.id, name: setups.name, archived: setups.archived }).from(setups).orderBy(asc(setups.name)).all()),
    tags: live(db.select({ id: tradeTags.id, name: tradeTags.name, polarity: tradeTags.polarity, archived: tradeTags.archived }).from(tradeTags).orderBy(asc(tradeTags.id)).all()),
    emotions: live(db.select({ id: emotions.id, name: emotions.name, archived: emotions.archived }).from(emotions).orderBy(asc(emotions.id)).all()),
    rules: live(db.select({ id: tradingRules.id, name: tradingRules.name, description: tradingRules.description, archived: tradingRules.archived }).from(tradingRules).orderBy(asc(tradingRules.id)).all()),
  };
}

export const listItemInput = z.strictObject({
  kind: z.enum(LIST_KINDS),
  name,
  polarity: z.enum(TAG_POLARITIES).optional().describe("Tags only."),
  source: z.enum(LOGGED_SOURCES).optional().describe("Accounts only. Default futures."),
  currency: z.string().trim().toUpperCase().regex(CURRENCY_RE, "Use a 3-letter currency code.").optional().describe("Accounts only. Default USD."),
  description: z.string().trim().max(300).optional().describe("Rules only."),
});

const TABLES = { account: tradingAccounts, setup: setups, tag: tradeTags, emotion: emotions, rule: tradingRules } as const;

export function addListItem(input: z.input<typeof listItemInput>): { kind: ListKind; id: number; name: string } {
  const { kind, name: value, polarity, source, currency, description } = parseInput(listItemInput, input);
  const table = TABLES[kind];
  if (getDb().select({ id: table.id }).from(table).where(sql`lower(${table.name}) = lower(${value})`).get()) {
    throw new ServiceError("conflict", `There's already one called “${value}”.`);
  }
  const db = getDb();
  let row: { id: number };
  switch (kind) {
    case "account":
      row = db.insert(tradingAccounts).values({ name: value, source: source ?? "futures", currency: currency ?? "USD" }).returning({ id: tradingAccounts.id }).get();
      break;
    case "tag":
      if (!polarity) throw invalid("A tag needs a polarity: mistake or positive.");
      row = db.insert(tradeTags).values({ name: value, polarity }).returning({ id: tradeTags.id }).get();
      break;
    case "rule":
      row = db.insert(tradingRules).values({ name: value, description: description || null }).returning({ id: tradingRules.id }).get();
      break;
    case "setup":
      row = db.insert(setups).values({ name: value }).returning({ id: setups.id }).get();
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
  const result = getDb().update(table).set({ archived }).where(eq(table.id, itemId)).run();
  if (result.changes === 0) throw notFound("Unknown item.");
}
