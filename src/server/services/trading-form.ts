// How the latest trades compare with the ones before them, and whether a trade is bigger than usual.
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { tradingAccounts, trades } from "@/db/schema";
import { lossAtStop } from "@/lib/trade-money";
import { LOGGED_SOURCES, netMinor, outcomeOf, SOL_CURRENCY, TRADE_KINDS, tradeR, type TradeKind, type TradingSide } from "@/lib/trading";
import { recentForm, rulesKept, sizeNote, usualRisk, type FormTrade, type RecentForm, type SizeNote } from "@/lib/trading-calm";
import { parseInput } from "./errors";
import { storedRates } from "./fx-rates";
import { checkInput } from "./practice";
import { currentTradingCalm } from "./settings";
import { solanaFacts } from "./solana-positions";
import { brokenRulesOf, isComplete, onSide } from "./trading";

type Which = { side: TradingSide; kind: TradeKind; currency: string };

/** Every trade of one side, kind and currency with its details, oldest first. */
function formTrades({ side, kind, currency }: Which): FormTrade[] {
  const rows = getDb()
    .select()
    .from(trades)
    .where(and(isNull(trades.deletedAt), isComplete, onSide(side), eq(trades.kind, kind), eq(trades.currency, currency)))
    .orderBy(asc(trades.entryAt), asc(trades.id))
    .all();
  const ids = rows.map((row) => row.id);
  const broken = brokenRulesOf(ids);
  const facts = currency === SOL_CURRENCY ? solanaFacts(ids) : null;
  const rates = storedRates();
  return rows.map((row) => {
    const net = netMinor(row.pnlMinor, row.feesMinor);
    const chain = facts?.get(row.id);
    return {
      id: row.id,
      net,
      r: tradeR(row),
      outcome: net === null ? null : (chain?.outcome ?? outcomeOf(net)),
      rules: rulesKept(broken.get(row.id)),
      risk: chain ? chain.solIn : lossAtStop(row, { rates }),
    };
  });
}

/** Of the trades themselves, not of the period or the filters a page is on: a run or a usual size is about now. */
export function getRecentForm(which: Omit<Which, "currency"> & { currency: string | null }): RecentForm {
  const { currency } = which;
  return recentForm(currency === null ? [] : formTrades({ ...which, currency }), currentTradingCalm());
}

/** The note on one trade, when it risked more than usual. */
export function sizeNoteOf(tradeId: number): SizeNote | null {
  const row = getDb().select({ source: trades.source, kind: trades.kind, currency: trades.currency }).from(trades).where(eq(trades.id, tradeId)).get();
  if (!row || currentTradingCalm().sizeDrift === 0) return null;
  return getRecentForm({ side: row.source === "solana" ? "solana" : "futures_forex", kind: row.kind, currency: row.currency }).sizes[tradeId] ?? null;
}

export const sizeInput = checkInput.extend({ accountId: checkInput.shape.accountId.nullable(), source: z.enum(LOGGED_SOURCES), kind: z.enum(TRADE_KINDS) });

/** Before a trade is taken: whether it risks more than usual. Null when it doesn't, or when that can't be known. */
export function checkSize(input: z.input<typeof sizeInput>): SizeNote | null {
  const { accountId, kind, ...trade } = parseInput(sizeInput, input);
  const { sizeDrift } = currentTradingCalm();
  if (sizeDrift === 0) return null;
  const side = "futures_forex";
  const db = getDb();
  const account = accountId === null ? undefined : db.select({ currency: tradingAccounts.currency }).from(tradingAccounts).where(eq(tradingAccounts.id, accountId)).get();
  // Without an account it's measured in the currency most trades are in.
  const currency = account?.currency ?? db.select({ currency: trades.currency }).from(trades).where(and(isNull(trades.deletedAt), onSide(side), eq(trades.kind, kind))).groupBy(trades.currency).orderBy(desc(sql`count(*)`)).get()?.currency;
  if (!currency) return null;
  const before = formTrades({ side, kind, currency });
  return sizeNote(lossAtStop({ ...trade, currency }, { rates: storedRates() }), usualRisk(before.map(({ risk }) => risk)), sizeDrift, before.at(-1)?.outcome ?? null);
}
