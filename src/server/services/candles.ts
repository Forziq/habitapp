// Candles around his forex trades, from Massive (formerly Polygon.io). Its free plan gives a day once it's over and
// takes five calls a minute, so the scheduler fetches one trade at a time. They stay on this site: its terms allow
// them for his own use only, so neither the API nor Claude gets them.
import { and, desc, eq, gte, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { tradeCandles, trades } from "@/db/schema";
import { candleSpan, readyAt, spanKey, type Candle, type CandleSpan } from "@/lib/candles";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";

const TIMEOUT_MS = 10_000;
/** The free plan's history. */
const HISTORY_MS = 729 * 24 * 3_600_000;
/** The day wasn't in yet, or it went wrong: when to look again, and when to leave it. */
const RETRY_MS = 6 * 3_600_000;
const MOST_TRIES = 6;
/** The key doesn't work, or too much was asked for. */
const REFUSED_MS = 3_600_000;
const MOST_CANDLES = 5000;

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { candlesPausedUntil?: number; candlesFetching?: boolean };

const answer = z.object({ results: z.array(z.object({ t: z.number(), o: z.number(), h: z.number(), l: z.number(), c: z.number() })).optional() });

type Timed = Pick<typeof trades.$inferSelect, "source" | "instrument" | "entryAt" | "entryTimeKnown" | "exitAt">;

function spanOf({ source, instrument, entryAt, entryTimeKnown, exitAt }: Timed): CandleSpan | null {
  return source === "forex" && instrument && entryTimeKnown && exitAt ? candleSpan({ instrument, entryAt: entryAt.getTime(), exitAt: exitAt.getTime() }) : null;
}

export type TradeCandles = { minutes: number; candles: Candle[] };

/** A trade's candles, if they've come in for the times it has now. */
export function candlesOf(tradeId: number): TradeCandles | null {
  const row = getDb().select().from(tradeCandles).innerJoin(trades, eq(trades.id, tradeCandles.tradeId)).where(eq(tradeCandles.tradeId, tradeId)).get();
  const span = row && spanOf(row.trades);
  return span && row.trade_candles.key === spanKey(span) && row.trade_candles.candles.length > 0 ? { minutes: span.minutes, candles: row.trade_candles.candles } : null;
}

/** The newest trade whose candles can be had and aren't here. */
function dueTrade(now: number): { id: number; span: CandleSpan; tries: number } | null {
  const rows = getDb()
    .select({ id: trades.id, source: trades.source, instrument: trades.instrument, entryAt: trades.entryAt, entryTimeKnown: trades.entryTimeKnown, exitAt: trades.exitAt, key: tradeCandles.key, tries: tradeCandles.tries, triedAt: tradeCandles.triedAt, fetchedAt: tradeCandles.fetchedAt })
    .from(trades)
    .leftJoin(tradeCandles, eq(tradeCandles.tradeId, trades.id))
    .where(and(eq(trades.source, "forex"), isNull(trades.deletedAt), isNotNull(trades.exitAt), isNotNull(trades.instrument), gte(trades.entryAt, new Date(now - HISTORY_MS))))
    .orderBy(desc(trades.entryAt))
    .all();
  for (const row of rows) {
    const span = spanOf(row);
    if (!span || readyAt(span) > now) continue;
    const same = row.key === spanKey(span);
    if (same && (row.fetchedAt || row.tries! >= MOST_TRIES || now - row.triedAt!.getTime() < RETRY_MS)) continue;
    return { id: row.id, span, tries: same ? row.tries! : 0 };
  }
  return null;
}

/** Fetches one trade's candles, if any are due. */
export async function refreshDueCandles(now = Date.now()): Promise<void> {
  if (!env.massiveKey || shared.candlesFetching || (shared.candlesPausedUntil ?? 0) > now) return;
  const due = dueTrade(now);
  if (!due) return;
  shared.candlesFetching = true;
  try {
    const candles = await askFor(due.span);
    const values = { key: spanKey(due.span), candles: candles ?? [], tries: due.tries + 1, triedAt: new Date(now), fetchedAt: candles?.length ? new Date(now) : null };
    getDb().insert(tradeCandles).values({ tradeId: due.id, ...values }).onConflictDoUpdate({ target: tradeCandles.tradeId, set: values }).run();
  } catch (error) {
    shared.candlesPausedUntil = now + REFUSED_MS;
    reportError("[candles] fetching candles failed", error);
  } finally {
    shared.candlesFetching = false;
  }
}

/** Null: the feed hasn't got them. Throws when it can't be asked at all, so the trade doesn't lose a try over it. */
async function askFor({ ticker, minutes, from, to }: CandleSpan): Promise<Candle[] | null> {
  // The key goes in a header, so it's never part of an address.
  const response = await fetch(`${env.massiveUrl}/v2/aggs/ticker/${ticker}/range/${minutes}/minute/${from}/${to}?adjusted=true&sort=asc&limit=${MOST_CANDLES * 10}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: "application/json", authorization: `Bearer ${env.massiveKey}` },
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Massive answered ${response.status}.`);
  const { results } = answer.parse(await response.json());
  return results?.slice(0, MOST_CANDLES).map(({ t, o, h, l, c }): Candle => [t, o, h, l, c]) ?? null;
}
