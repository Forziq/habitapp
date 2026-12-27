// Live trades from MetaTrader 5, sent by public/metatrader/LifeOS.mq5 as they close. Only live ones: a demo
// account's are left out (Egor, 27 Dec 2026). A trade comes in once, whatever is sent again, and one he removed
// stays removed. One he had logged by hand already is filled in instead of added twice.
import { and, count, desc, eq, gte, isNull, lte } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mt5Accounts, mt5Positions, trades, tradingAccounts, type Trade } from "@/db/schema";
import { parsePair } from "@/lib/forex";
import { CURRENCY_RE, minorToDecimal, parseDecimal, toMinor } from "@/lib/trading";
import { reportError } from "@/server/report-error";
import { invalid, notFound, ServiceError } from "./errors";
import { addListItem, insertTrade, updateTrade } from "./trading";

const MODES = ["real", "demo", "contest"] as const;
export type Mt5Mode = (typeof MODES)[number];

/** Without the zeros MetaTrader pads it with. */
const decimal = z.string().max(40).transform((text, ctx) => {
  const value = parseDecimal(text);
  if (value !== null) return value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
  ctx.addIssue({ code: "custom", message: "Not a number." });
  return z.NEVER;
});
const ms = z.number().int().positive();

export const mt5Batch = z.strictObject({
  account: z.strictObject({ login: z.string().regex(/^\d{1,20}$/), server: z.string().trim().min(1).max(120), currency: z.string().trim().toUpperCase().regex(CURRENCY_RE), mode: z.enum(MODES) }),
  /** The server's clock against UTC. */
  offsetMinutes: z.number().int().min(-14 * 60).max(14 * 60),
  trades: z
    .array(
      z.strictObject({
        position: z.string().regex(/^\d{1,20}$/),
        symbol: z.string().trim().min(1).max(40),
        side: z.enum(["buy", "sell"]),
        volume: decimal,
        /** Milliseconds, on the server's clock. */
        openTime: ms,
        closeTime: ms,
        openPrice: decimal,
        closePrice: decimal,
        stop: decimal.nullable(),
        target: decimal.nullable(),
        profit: decimal,
        /** Commission, swap and fees. Below zero when the swap paid him more than the rest cost. */
        costs: decimal,
      }),
    )
    .max(50),
});
export type Mt5Batch = z.output<typeof mt5Batch>;
type Sent = Mt5Batch["trades"][number];

export type Mt5Result = { ok: true; skipped?: "demo"; added: number; filled: number; known: number; problems: number };

/** "GBPJPY.r" and "XAUUSDm" are GBPJPY and XAUUSD with every broker. Anything else loses only what comes after a dot. */
export function mt5Instrument(symbol: string): string {
  const pair = parsePair(symbol);
  if (pair) return `${pair.base}${pair.quote}`;
  const name = symbol.trim().toUpperCase();
  return name.match(/^(XAU|XAG|XPT|XPD)(USD|EUR|GBP)/)?.[0] ?? name.split(".")[0];
}

/** Notes that this account was in touch, and returns it. A live one gets an account in the journal the first time. */
function known({ login, server, currency, mode }: Mt5Batch["account"]): typeof mt5Accounts.$inferSelect {
  const db = getDb();
  const seen = db.select().from(mt5Accounts).where(and(eq(mt5Accounts.login, login), eq(mt5Accounts.server, server))).get();
  const row = seen
    ? db.update(mt5Accounts).set({ mode, currency, lastSeenAt: new Date() }).where(eq(mt5Accounts.id, seen.id)).returning().get()
    : db.insert(mt5Accounts).values({ login, server, currency, mode, lastSeenAt: new Date() }).returning().get();
  if (mode !== "real" || row.accountId !== null) return row;
  return db.update(mt5Accounts).set({ accountId: ownAccount(login, currency) }).where(eq(mt5Accounts.id, row.id)).returning().get();
}

function ownAccount(login: string, currency: string): number {
  const called = `MetaTrader ${login.slice(-4)}`;
  const same = getDb().select().from(tradingAccounts).where(eq(tradingAccounts.name, called)).get();
  if (same && same.source === "forex" && same.currency === currency && !same.practice) return same.id;
  return addListItem({ kind: "account", name: same ? `${called} ${currency}` : called, source: "forex", currency }).id;
}

/** He logs a trade by the minute, a little early or late. */
const NEAR_MS = 3 * 60_000;

function loggedByHand(direction: "long" | "short", instrument: string, entryAt: Date): Trade | undefined {
  return getDb()
    .select({ trade: trades })
    .from(trades)
    .leftJoin(mt5Positions, eq(mt5Positions.tradeId, trades.id))
    .where(and(eq(trades.kind, "live"), eq(trades.source, "forex"), isNull(trades.deletedAt), isNull(mt5Positions.tradeId), eq(trades.direction, direction), eq(trades.entryTimeKnown, true), gte(trades.entryAt, new Date(entryAt.getTime() - NEAR_MS)), lte(trades.entryAt, new Date(entryAt.getTime() + NEAR_MS))))
    .all()
    .map((row) => row.trade)
    .find((trade) => trade.instrument !== null && mt5Instrument(trade.instrument) === instrument);
}

/** Saves what came in. A trade that can't be is counted and left: the rest still come in, and MetaTrader sends it again the next time it starts. */
export function takeMt5Trades({ account, offsetMinutes, trades: sent }: Mt5Batch): Mt5Result {
  const result: Mt5Result = { ok: true, added: 0, filled: 0, known: 0, problems: 0 };
  const row = getDb().transaction(() => known(account));
  if (account.mode !== "real") return { ...result, skipped: "demo" };
  for (const one of sent) {
    try {
      result[getDb().transaction(() => take(row, one, offsetMinutes * 60_000))] += 1;
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
      result.problems += 1;
      reportError("[mt5] a trade couldn't be saved", error);
    }
  }
  return result;
}

function take(account: typeof mt5Accounts.$inferSelect, sent: Sent, offsetMs: number): "added" | "filled" | "known" {
  const db = getDb();
  if (db.select().from(mt5Positions).where(and(eq(mt5Positions.mt5AccountId, account.id), eq(mt5Positions.position, sent.position))).get()) return "known";
  const instrument = mt5Instrument(sent.symbol);
  const direction = sent.side === "buy" ? "long" : "short";
  const [entryAt, exitAt] = [new Date(sent.openTime - offsetMs), new Date(sent.closeTime - offsetMs)];
  const costs = toMinor(sent.costs);
  // Costs are never below zero in the journal: a swap that paid is part of the P&L.
  const [pnlMinor, feesMinor] = [toMinor(sent.profit) - Math.min(0, costs), Math.max(0, costs)];
  const hand = loggedByHand(direction, instrument, entryAt);
  const tradeId = hand
    ? fill(hand, { account, sent, exitAt, pnlMinor, feesMinor })
    : insertTrade({ source: "forex", kind: "live", accountId: account.accountId, instrument, direction, entryAt, exitAt, entryPrice: sent.openPrice, exitPrice: sent.closePrice, stopPrice: sent.stop, targetPrice: sent.target, size: sent.volume, pnlMinor, feesMinor, currency: account.currency });
  db.insert(mt5Positions).values({ mt5AccountId: account.id, position: sent.position, tradeId }).run();
  return hand ? "filled" : "added";
}

/** Only what he left empty: what he typed stays. */
function fill(trade: Trade, { account, sent, exitAt, pnlMinor, feesMinor }: { account: typeof mt5Accounts.$inferSelect; sent: Sent; exitAt: Date; pnlMinor: number; feesMinor: number }): number {
  const empty = trade.pnlMinor === null || trade.pnlAuto;
  // His own figures are in his account's currency, so money only comes along when that's the same one.
  const sameMoney = trade.accountId === null || trade.currency === account.currency;
  updateTrade({
    id: trade.id,
    ...(trade.accountId === null && empty && account.accountId !== null && { accountId: account.accountId }),
    ...(trade.exitAt === null && { exitAt: exitAt.toISOString() }),
    ...(trade.entryPrice === null && { entryPrice: sent.openPrice }),
    ...(trade.exitPrice === null && { exitPrice: sent.closePrice }),
    ...(trade.stopPrice === null && sent.stop && { stopPrice: sent.stop }),
    ...(trade.targetPrice === null && sent.target && { targetPrice: sent.target }),
    ...(trade.size === null && { size: sent.volume }),
    ...(empty && sameMoney && { pnl: minorToDecimal(pnlMinor, account.currency), ...(trade.feesMinor === 0 && { fees: minorToDecimal(feesMinor, account.currency) }) }),
  });
  return trade.id;
}

export type Mt5AccountItem = { id: number; /** The login's last digits. */ ending: string; server: string; currency: string; live: boolean; accountId: number | null; lastSeenAt: string; trades: number };

export function listMt5Accounts(): Mt5AccountItem[] {
  const db = getDb();
  return db
    .select()
    .from(mt5Accounts)
    .orderBy(desc(mt5Accounts.lastSeenAt))
    .all()
    .map(({ id, login, server, currency, mode, accountId, lastSeenAt }) => ({ id, ending: login.slice(-4), server, currency, live: mode === "real", accountId, lastSeenAt: lastSeenAt.toISOString(), trades: db.select({ n: count() }).from(mt5Positions).where(eq(mt5Positions.mt5AccountId, id)).get()!.n }));
}

/** Which of his accounts its next trades go to. */
export function setMt5Account(mt5AccountId: number, accountId: number): void {
  const db = getDb();
  const row = db.select().from(mt5Accounts).where(eq(mt5Accounts.id, mt5AccountId)).get();
  const account = db.select().from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  if (!row || !account) throw notFound("Unknown account.");
  if (account.practice || account.source !== "forex") throw invalid("Live trades from MetaTrader go to a live forex account.");
  if (account.currency !== row.currency) throw invalid(`That account is in ${account.currency}, and this one in ${row.currency}.`);
  db.update(mt5Accounts).set({ accountId }).where(eq(mt5Accounts.id, mt5AccountId)).run();
}
