// The journal by day: each day's session plan, planned trades, trades and wrap-up.
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { tradingDays, tradingSessions, type TradingDay } from "@/db/schema";
import { NO_TRADE_REASONS, type CoachReview, type NoTradeReason, type ReviewOrigin, type TradeKind, type TradeSource, type TradingSide } from "@/lib/trading";
import { requeueJobRow, targetsWithOpenJob } from "./ai-queue-rows";
import { invalid, notFound, parseInput } from "./errors";
import { listPlans, type PlanRow } from "./trade-plans";
import { getSession, listTrades, tradesOn, type SessionView, type TradeRow } from "./trading";
import { attachImages, coachReview, daySide, requirePastDay, screenshotsOf, TEXT_MAX, tradingDay, type CoachInput, type NewImage, type Screenshot } from "./trading-shared";
import { calendarDate, defined } from "./validation";

export type WrapUp = {
  id: number;
  comment: string | null;
  /** Only on a day without trades. */
  noTradesReason: NoTradeReason | null;
  screenshots: Screenshot[];
  coach: CoachReview | null;
  reviewQueued: boolean;
};

export type DayView = {
  date: string;
  side: TradingSide;
  /** trades counts the live and paper ones; backtests and plans don't count. */
  session: SessionView;
  plans: PlanRow[];
  trades: TradeRow[];
  wrapUp: WrapUp | null;
};

const DAY_TRADES = 200;
const isDay = (date: string, side: TradingSide) => and(eq(tradingDays.date, date), eq(tradingDays.side, side));

export const dayInput = z.strictObject({
  date: calendarDate.optional().describe("The trading day. Default: today."),
  side: daySide,
  comment: z.string().trim().max(TEXT_MAX).transform((text) => text || null).nullable().optional().describe("Egor's words about the whole day. Never Claude's own."),
  noTradesReason: z
    .enum(NO_TRADE_REASONS)
    .nullable()
    .optional()
    .describe("Why there were no trades: order_not_filled, no_setup, stayed_out (on purpose) or couldnt_trade. Only for a day without trades."),
});
export type DayInput = z.input<typeof dayInput>;

function dayRow(date: string, side: TradingSide): TradingDay | undefined {
  return getDb().select().from(tradingDays).where(isDay(date, side)).get();
}

function wrapUpOf(row: TradingDay, trades: number): WrapUp {
  return {
    id: row.id,
    comment: row.comment,
    noTradesReason: trades === 0 ? row.noTradesReason : null,
    screenshots: screenshotsOf({ dayId: row.id }),
    coach: row.coach,
    reviewQueued: targetsWithOpenJob("review_day", "trading_days", [row.id]).has(row.id),
  };
}

export function getTradingDay(date?: string, side: TradingSide = "futures_forex"): DayView {
  const day = requirePastDay(date ? parseInput(calendarDate, date) : tradingDay(new Date()));
  const row = dayRow(day, side);
  const session = getSession(day, side);
  return {
    date: day,
    side,
    session,
    // Plans are for futures and forex: nothing on the Solana side is planned as a trade.
    plans: side === "solana" ? [] : listPlans({ from: day, to: day }).plans,
    trades: listTrades({ from: day, to: day, side, limit: DAY_TRADES }).trades,
    wrapUp: row ? wrapUpOf(row, session.trades) : null,
  };
}

export function getTradingDayById(dayId: number): DayView {
  const row = getDb().select({ date: tradingDays.date, side: tradingDays.side }).from(tradingDays).where(eq(tradingDays.id, dayId)).get();
  if (!row) throw notFound("Unknown trading day.");
  return getTradingDay(row.date, row.side);
}

/** Saves the wrap-up and queues the day's review. Fields left out stay as they are. images: uploaded in the app. */
export function saveTradingDay(input: DayInput, images: NewImage[] = []): DayView {
  const { date, side, ...fields } = parseInput(dayInput, input);
  const day = requirePastDay(date ?? tradingDay(new Date()));
  if (fields.noTradesReason && tradesOn(day, side) > 0) throw invalid("There are trades on this day.");
  return getDb().transaction(() => {
    const values = { ...defined(fields), updatedAt: new Date() };
    const row = getDb()
      .insert(tradingDays)
      .values({ date: day, side, ...values })
      .onConflictDoUpdate({ target: [tradingDays.date, tradingDays.side], set: values })
      .returning()
      .get();
    attachImages({ dayId: row.id }, images);
    const saved = getTradingDay(day, side);
    const { comment, noTradesReason, screenshots, coach } = saved.wrapUp!;
    if (!comment && !noTradesReason && screenshots.length === 0 && !coach) throw invalid("Add a comment, a screenshot or a reason.");
    requeueJobRow("review_day", "trading_days", row.id);
    return getTradingDay(day, side);
  });
}

export function setDayCoach(dayId: number, review: CoachInput, origin?: ReviewOrigin): DayView {
  getDb().update(tradingDays).set({ coach: coachReview(review, origin) }).where(eq(tradingDays.id, dayId)).run();
  return getTradingDayById(dayId);
}

export type JournalFilter = { from: string; to: string; side?: TradingSide; source?: Exclude<TradeSource, "solana">; kind?: TradeKind; tag?: string };

/**
 * One side's days with something in them, newest first. A market or a tag is about trades and plans, so with one
 * on only days with a match are shown. So it is for backtests: they carry a past chart's dates. Plans have no tags and are never backtests or for Solana.
 */
export function journalDays({ from, to, side = "futures_forex", source, kind, tag }: JournalFilter): { days: DayView[]; next: number | null } {
  const { trades, next } = listTrades({ from, to, side, source, kind, tag, limit: DAY_TRADES });
  // When the list is cut short, so are the days: an older one would look as if it had no trades.
  const first = next === null ? from : trades[trades.length - 1].day;
  const plans = tag || kind === "backtest" || side === "solana" ? [] : listPlans({ from: first, to, source, kind }).plans;
  const dates = new Set([...trades, ...plans].map((item) => item.day));
  const db = getDb();
  const wraps = db.select().from(tradingDays).where(and(eq(tradingDays.side, side), gte(tradingDays.date, first), lte(tradingDays.date, to))).orderBy(desc(tradingDays.date)).all();
  if (!source && !tag && kind !== "backtest") {
    const sessions = db.select({ date: tradingSessions.date }).from(tradingSessions).where(and(eq(tradingSessions.side, side), gte(tradingSessions.date, first), lte(tradingSessions.date, to))).all();
    for (const { date } of [...sessions, ...wraps]) dates.add(date);
  }
  const days = [...dates].sort().reverse().map((date) => {
    const session = getSession(date, side);
    const row = wraps.find((wrap) => wrap.date === date);
    return {
      date,
      side,
      session,
      plans: plans.filter((plan) => plan.day === date),
      trades: trades.filter((trade) => trade.day === date),
      wrapUp: row ? wrapUpOf(row, session.trades) : null,
    };
  });
  return { days, next };
}
