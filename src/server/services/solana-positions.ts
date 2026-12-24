// Solana positions as trades (§10). They are built from the wallet's events and Egor's corrections and
// can be built again at any time. A rebuild only writes what comes from the chain: tags, notes, reviews
// and screenshots hang on the trade, which keeps its id because its key stays the same.
import { randomUUID } from "node:crypto";
import type Decimal from "decimal.js";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  solanaCorrections,
  solanaEvents,
  solanaPositionEvents,
  solanaPositions,
  solanaRates,
  solanaReflections,
  solanaTokens,
  solanaWallets,
  trades,
  type SolanaEvent,
  type SolanaPosition,
  type SolanaWallet,
} from "@/db/schema";
import { findOrphanKeys } from "@/lib/positions/corrections";
import { buildPositions } from "@/lib/positions/engine";
import type { EngineEvent, Position, PositionStatus, TokenInfo } from "@/lib/positions/types";
import { shortAddress } from "@/lib/solana/address";
import { lamportsToSol, toDecimal } from "@/lib/solana/decimal";
import { positionEur, sumEur, type EurEvent, type PositionEur } from "@/lib/solana/eur";
import { sumBig } from "@/lib/solana/lamports";
import type { Venue } from "@/lib/solana/parser/types";
import type { TradeFigures } from "@/lib/solana/parity";
import { floorMinute } from "@/lib/solana/rates";
import { minorToDecimal, SOL_CURRENCY, type Outcome } from "@/lib/trading";
import { dismissOpenJobs, queueJobRow } from "./ai-queue-rows";
import { linkCaptures } from "./extension-captures";
import { dayChanged, tradingDay } from "./trading-shared";

const PRICE_DECIMALS = 18;
const NAME_MAX = 40;

const decimalText = (value: Decimal | null): string | null => value?.toDecimalPlaces(PRICE_DECIMALS).toFixed() ?? null;
const solText = (lamports: bigint): string => minorToDecimal(Number(lamports), SOL_CURRENCY);
const wholeTokens = (raw: bigint, decimals: number | null): string => toDecimal(raw).div(toDecimal(10).pow(decimals ?? 0)).toFixed();

/** Anyone can name a token anything: one short line of plain text is kept. */
export function tokenText(text: string | null): string | null {
  return text?.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, NAME_MAX) || null;
}

const engineEvent = (row: SolanaEvent): EngineEvent => ({ ...row, id: BigInt(row.id), slot: BigInt(row.slot) });

/** What the chain says about a trade. Everything else on the trade is Egor's or Claude's. */
function tradeColumns(position: Position, token: { symbol: string | null; decimals: number | null } | undefined, decimals: number | null) {
  const open = position.status === "open";
  // Tokens that came for nothing were never bought: what was sold and held is the size then.
  const size = position.qtyBoughtRaw > 0n ? position.qtyBoughtRaw : position.qtySoldRaw + position.qtyHeldRaw;
  return {
    instrument: token?.symbol ?? shortAddress(position.mint),
    entryAt: position.openedAt,
    exitAt: position.closedAt,
    entryPrice: decimalText(position.avgEntryPrice) ?? "0",
    exitPrice: open ? null : decimalText(position.avgExitPrice),
    size: wholeTokens(size, decimals),
    pnlMinor: position.outcome === null ? null : Number(position.grossPnl),
    feesMinor: Number(position.feesTotal),
    updatedAt: new Date(),
  };
}

/** links goes along unused: it isn't a column, and has a table of its own. */
function positionColumns({ avgEntryPrice, avgExitPrice, entryMcSol, exitMcSol, roi, ...rest }: Position) {
  return {
    ...rest,
    avgEntryPrice: decimalText(avgEntryPrice),
    avgExitPrice: decimalText(avgExitPrice),
    entryMcSol: decimalText(entryMcSol),
    exitMcSol: decimalText(exitMcSol),
    roi: decimalText(roi),
  };
}

/**
 * Builds the positions of these tokens again. A trade whose position is gone is hidden with its notes,
 * and comes back if the position does. review: queue the trades that have just closed for a review,
 * which an import of old trades doesn't. Returns how many trades weren't in the journal before.
 */
export function rebuildPositions(wallet: SolanaWallet, mints: readonly string[], { review }: { review: boolean }): number {
  if (mints.length === 0) return 0;
  const db = getDb();
  return db.transaction(() => {
    const ofMints = and(eq(solanaPositions.walletId, wallet.id), inArray(solanaPositions.mint, [...mints]));
    const events = db
      .select()
      .from(solanaEvents)
      .where(and(eq(solanaEvents.walletId, wallet.id), inArray(solanaEvents.mint, [...mints])))
      .all();
    const corrections = db.select().from(solanaCorrections).where(eq(solanaCorrections.walletId, wallet.id)).all();
    const tokens = new Map(db.select().from(solanaTokens).where(inArray(solanaTokens.mint, [...mints])).all().map((token) => [token.mint, token]));
    const { positions } = buildPositions(events.map(engineEvent), corrections, {
      walletId: wallet.id,
      breakevenPct: toDecimal(wallet.breakevenPct),
      dustPct: toDecimal(wallet.dustPct),
      dustSolLamports: wallet.dustLamports,
      tokens: Object.fromEntries([...tokens].map(([mint, { decimals, supplyRaw, chainCreatedAt }]) => [mint, { decimals, supplyRaw, chainCreatedAt } satisfies TokenInfo])),
    });
    const eventDecimals = new Map(events.flatMap((event) => (event.mint !== null && event.tokenDecimals !== null ? [[event.mint, event.tokenDecimals] as const] : [])));

    const before = new Map(
      db.select({ key: solanaPositions.positionKey, tradeId: solanaPositions.tradeId, outcome: solanaPositions.outcome }).from(solanaPositions).where(ofMints).all().map((row) => [row.key, row]),
    );
    db.delete(solanaPositions).where(ofMints).run();

    for (const position of positions) {
      const token = tokens.get(position.mint);
      const columns = tradeColumns(position, token, eventDecimals.get(position.mint) ?? token?.decimals ?? null);
      const { id: tradeId } = db
        .insert(trades)
        .values({ source: "solana", kind: "live", direction: "long", currency: SOL_CURRENCY, positionKey: position.positionKey, dedupeKey: position.positionKey, ...columns })
        .onConflictDoUpdate({ target: trades.positionKey, set: { ...columns, deletedAt: null } })
        .returning({ id: trades.id })
        .get();
      db.insert(solanaPositions).values({ ...positionColumns(position), tradeId }).run();
      if (position.links.length > 0) {
        db.insert(solanaPositionEvents)
          .values(position.links.map(({ parsedEventId, role }) => ({ positionKey: position.positionKey, eventId: Number(parsedEventId), role })))
          .run();
      }
      if (review && position.outcome !== null && !before.get(position.positionKey)?.outcome) {
        queueJobRow("review_trade", "trades", tradeId);
        dayChanged(tradingDay(position.openedAt), "solana");
      }
    }

    const live = new Set(positions.map((position) => position.positionKey));
    for (const { key, tradeId } of before.values()) {
      if (live.has(key)) continue;
      db.update(trades).set({ deletedAt: new Date() }).where(eq(trades.id, tradeId)).run();
      dismissOpenJobs("trades", tradeId, "The trade isn't in the journal any more.");
    }
    linkCaptures(wallet.id, mints);
    return positions.filter((position) => !before.has(position.positionKey)).length;
  });
}

/** Every token the wallet has traded. */
export function walletMints(walletId: string): string[] {
  return getDb()
    .selectDistinct({ mint: solanaEvents.mint })
    .from(solanaEvents)
    .where(and(eq(solanaEvents.walletId, walletId), isNotNull(solanaEvents.mint)))
    .all()
    .map((row) => row.mint!);
}

// Taking a trade out ------------------------------------------------------------------------------

function positionOf(positionKey: string): { wallet: SolanaWallet; mint: string } | null {
  const row = getDb()
    .select({ wallet: solanaWallets, mint: solanaPositions.mint })
    .from(solanaPositions)
    .innerJoin(solanaWallets, eq(solanaWallets.id, solanaPositions.walletId))
    .where(eq(solanaPositions.positionKey, positionKey))
    .get();
  return row ?? null;
}

/** Takes a position out of the journal. It's a correction, so rebuilds and syncs leave it out too. */
export function voidPosition(positionKey: string): void {
  const found = positionOf(positionKey);
  if (!found) return;
  getDb().transaction(() => {
    getDb().insert(solanaCorrections).values({ id: randomUUID(), walletId: found.wallet.id, type: "VOID", payload: { positionKey } }).run();
    rebuildPositions(found.wallet, [found.mint], { review: false });
  });
}

const isVoid = eq(solanaCorrections.type, "VOID");

/** Puts the trades Egor removed back, with their notes. Returns how many. */
export function restoreVoided(wallet: SolanaWallet): number {
  return getDb().transaction(() => {
    const removed = getDb().delete(solanaCorrections).where(and(eq(solanaCorrections.walletId, wallet.id), isVoid)).run().changes;
    if (removed > 0) rebuildPositions(wallet, walletMints(wallet.id), { review: false });
    return removed;
  });
}

/** Trades with nothing behind them: removed by Egor, or left without a position by a rebuild. */
export function withoutPosition(walletId: string): { removed: number; orphaned: number } {
  const db = getDb();
  const voided = db.select({ payload: solanaCorrections.payload }).from(solanaCorrections).where(and(eq(solanaCorrections.walletId, walletId), isVoid)).all().map((row) => String(row.payload.positionKey));
  const keys = db.select({ key: trades.positionKey }).from(trades).where(sql`${trades.positionKey} like ${`${walletId}:%`}`).all().map((row) => row.key!);
  const live = db.select({ key: solanaPositions.positionKey }).from(solanaPositions).where(eq(solanaPositions.walletId, walletId)).all().map((row) => row.key);
  return { removed: voided.length, orphaned: findOrphanKeys(keys, [...live, ...voided]).length };
}

// Euro ----------------------------------------------------------------------------------------------

type Linked = { positionKey: string; role: EurEvent["role"]; event: SolanaEvent };

const eventFees = (event: SolanaEvent): bigint => event.networkBaseFee + event.priorityFee + event.tip + event.platformFee;

function linkedEvents(positionKeys: string[]): Linked[] {
  if (positionKeys.length === 0) return [];
  return getDb()
    .select({ positionKey: solanaPositionEvents.positionKey, role: solanaPositionEvents.role, event: solanaEvents })
    .from(solanaPositionEvents)
    .innerJoin(solanaEvents, eq(solanaEvents.id, solanaPositionEvents.eventId))
    .where(inArray(solanaPositionEvents.positionKey, positionKeys))
    .orderBy(asc(solanaEvents.slot), asc(solanaEvents.signature), asc(solanaEvents.eventIndex))
    .all();
}

/** Each position in euro, every leg at the rate of its own minute. A figure with an unknown rate is null. */
function inEuro(positions: SolanaPosition[], linked: Linked[]): Map<string, PositionEur> {
  const minutes = [...new Set(linked.map(({ event }) => floorMinute(event.blockTime).getTime()))].map((time) => new Date(time));
  const rates = new Map(
    minutes.length === 0
      ? []
      : getDb().select().from(solanaRates).where(inArray(solanaRates.minute, minutes)).all().map(({ minute, rate }) => [minute.getTime(), rate === null ? null : toDecimal(rate)]),
  );
  const byKey = new Map<string, EurEvent[]>();
  for (const { positionKey, role, event } of linked) {
    const entry: EurEvent = { role, kind: event.kind, swapSol: event.swapSol, fee: eventFees(event), rate: rates.get(floorMinute(event.blockTime).getTime()) ?? null };
    byKey.set(positionKey, [...(byKey.get(positionKey) ?? []), entry]);
  }
  return new Map(positions.map((position) => [position.positionKey, positionEur(position, byKey.get(position.positionKey) ?? [])]));
}

const euroText = (value: Decimal | null): string | null => value?.toFixed(2) ?? null;

// Views -----------------------------------------------------------------------------------------------

export type SolanaFill = {
  at: string;
  kind: "buy" | "sell" | "received" | "sent";
  /** Whole tokens. */
  tokens: string;
  /** What the swap paid or brought in. Null for tokens that were only moved. */
  sol: string | null;
  fees: string;
  signature: string;
};

export type SolanaDetail = {
  mint: string;
  name: string | null;
  status: PositionStatus;
  venue: Venue;
  /** Decimal strings, in SOL. */
  solIn: string;
  solOut: string;
  /** What the tokens still held cost. */
  basisRemaining: string;
  tokensHeld: string;
  /** Net result over the SOL put in, e.g. 0.04. Null while open. */
  roi: number | null;
  /** In SOL. */
  entryMarketCap: number | null;
  exitMarketCap: number | null;
  holdingSeconds: number | null;
  tokenAgeSeconds: number | null;
  fees: { network: string; priority: string; tip: string; platform: string; failed: string };
  failedAttempts: number;
  /** Deposits for the token's account. Not part of the result. */
  rentPaid: string;
  rentRefunded: string;
  /** At the SOL price of each minute. Null when it isn't known. */
  eur: { in: string | null; out: string | null; fees: string | null; net: string | null };
  fills: SolanaFill[];
  /** What makes this result unusual, in words. */
  notes: string[];
  /** What Egor wrote about it in the old journal, beyond what every trade has. */
  reflection: { label: string; text: string }[];
};

const FILL_KINDS: Partial<Record<SolanaEvent["kind"], SolanaFill["kind"]>> = { BUY: "buy", SELL: "sell", TOKEN_IN: "received", TOKEN_OUT: "sent" };

const FLAG_NOTES: Record<string, string> = {
  zero_cost_basis: "Sold without a buy in the journal, so there's no cost to compare with.",
  zero_cost_in: "Some of the tokens were received, not bought. They count as costing nothing.",
  transferred: "Some of the tokens were sent away. They left at their average cost, without a result.",
  written_off_basis: "The tokens left over were written off as a loss.",
};

const DRIVERS = { good_execution: "Good execution", luck: "Luck", poor_execution: "Poor execution", mixed: "A mix" };
const TERMINALS = { axiom: "Axiom", padre: "Padre", other: "Another" };

/** The old journal's answers that were given, in the order it asked them. */
function oldReflection(positionKey: string): SolanaDetail["reflection"] {
  const row = getDb().select().from(solanaReflections).where(eq(solanaReflections.positionKey, positionKey)).get();
  if (!row) return [];
  const rating = (value: number | null) => value && `${value} of 5`;
  const yesNo = (value: boolean | null) => value !== null && (value ? "Yes" : "No");
  const level = (percent: string | null, marketCap: string | null) => [percent && `${percent}%`, marketCap && `${marketCap} SOL market cap`].filter(Boolean).join(", ");
  const answers: [string, string | number | false | null | undefined][] = [
    ["Grade", row.grade],
    ["Confidence", rating(row.confidence)],
    ["Terminal", row.terminal && TERMINALS[row.terminal]],
    ["Planned", yesNo(row.planned)],
    ["Entry", rating(row.entryQuality)],
    ["Exit", rating(row.exitQuality)],
    ["Would take it again", yesNo(row.takeAgain)],
    ["Decided by", row.outcomeDriver && DRIVERS[row.outcomeDriver]],
    ["Target", level(row.plannedTargetPct, row.plannedTargetMc)],
    ["Stop", level(row.plannedStopPct, row.plannedStopMc)],
    ["Why I got in", row.entryReason],
    ["Confirmation", row.confirmation],
    ["Would cancel the idea", row.invalidation],
    ["Went well", row.wentWell],
    ["Went badly", row.wentBadly],
    ["Would change", row.wouldChange],
  ];
  return answers.flatMap(([label, text]) => (text ? [{ label, text: String(text) }] : []));
}

export function solanaDetail(tradeId: number): SolanaDetail | null {
  const db = getDb();
  const row = db
    .select({ position: solanaPositions, token: solanaTokens })
    .from(solanaPositions)
    .leftJoin(solanaTokens, eq(solanaTokens.mint, solanaPositions.mint))
    .where(eq(solanaPositions.tradeId, tradeId))
    .get();
  if (!row) return null;
  const { position, token } = row;
  const linked = linkedEvents([position.positionKey]);
  const decimals = linked.find(({ event }) => event.tokenDecimals !== null)?.event.tokenDecimals ?? token?.decimals ?? null;
  const eur = inEuro([position], linked).get(position.positionKey)!;
  return {
    mint: position.mint,
    name: token?.name ?? null,
    status: position.status,
    venue: position.entryVenue,
    solIn: solText(position.solIn),
    solOut: solText(position.solOut),
    basisRemaining: solText(position.basisRemaining),
    tokensHeld: wholeTokens(position.qtyHeldRaw, decimals),
    roi: position.roi === null ? null : Number(position.roi),
    entryMarketCap: position.entryMcSol === null ? null : Number(position.entryMcSol),
    exitMarketCap: position.exitMcSol === null ? null : Number(position.exitMcSol),
    holdingSeconds: position.holdingSeconds,
    tokenAgeSeconds: position.tokenAgeAtEntrySeconds,
    fees: {
      network: solText(position.feeNetwork),
      priority: solText(position.feePriority),
      tip: solText(position.feeTip),
      platform: solText(position.feePlatform),
      failed: solText(position.feeFailed),
    },
    failedAttempts: position.failedCount,
    rentPaid: solText(position.rentPaid),
    rentRefunded: solText(position.rentRefunded),
    eur: { in: euroText(eur.solIn), out: euroText(eur.solOut), fees: euroText(eur.fees), net: euroText(eur.netPnl) },
    fills: linked.flatMap(({ role, event }) => {
      const kind = role === "fill" ? FILL_KINDS[event.kind] : undefined;
      if (!kind) return [];
      const swap = kind === "buy" || kind === "sell";
      return [
        {
          at: event.blockTime.toISOString(),
          kind,
          tokens: wholeTokens(event.tokenAmountRaw, event.tokenDecimals ?? decimals),
          sol: swap ? solText(event.swapSol < 0n ? -event.swapSol : event.swapSol) : null,
          fees: solText(eventFees(event)),
          signature: event.signature,
        },
      ];
    }),
    notes: Object.entries(FLAG_NOTES).flatMap(([flag, note]) => (flag in position.flags ? [note] : [])),
    reflection: oldReflection(position.positionKey),
  };
}

/** Every position of a wallet as the old journal lists them, to compare the two. */
export function positionFigures(walletId: string): (TradeFigures & { token: string })[] {
  const rows = getDb()
    .select({ position: solanaPositions, symbol: solanaTokens.symbol })
    .from(solanaPositions)
    .leftJoin(solanaTokens, eq(solanaTokens.mint, solanaPositions.mint))
    .where(eq(solanaPositions.walletId, walletId))
    .all();
  const positions = rows.map((row) => row.position);
  const linked = linkedEvents(positions.map((position) => position.positionKey));
  const firstFill = new Map<string, string>();
  for (const { positionKey, role, event } of linked) if (role === "fill" && !firstFill.has(positionKey)) firstFill.set(positionKey, event.signature);
  const eur = inEuro(positions, linked);
  return rows.map(({ position: { positionKey, mint, openedAt, outcome, netPnl }, symbol }) => ({
    ref: `${mint}:${firstFill.get(positionKey)}`,
    token: symbol ?? shortAddress(mint),
    openedAt: openedAt.toISOString(),
    outcome,
    net: outcome === null ? null : lamportsToSol(netPnl).toFixed(),
    eur: outcome === null ? null : euroText(eur.get(positionKey)!.netPnl),
  }));
}

export type SolanaFacts = {
  outcome: Outcome | null;
  holdSeconds: number | null;
  ageSeconds: number | null;
  venue: Venue;
  /** In SOL: what was put in, and what the tokens still held cost. */
  solIn: number;
  stillIn: number;
  /** Net result over the SOL put in: 0.04 is 4%. Null while open. */
  roi: number | null;
};

/** What the lists and stats need of each Solana trade. */
export function solanaFacts(tradeIds: number[]): Map<number, SolanaFacts> {
  if (tradeIds.length === 0) return new Map();
  const rows = getDb().select().from(solanaPositions).where(inArray(solanaPositions.tradeId, tradeIds)).all();
  return new Map(
    rows.map((row) => [
      row.tradeId,
      {
        outcome: row.outcome,
        holdSeconds: row.holdingSeconds,
        ageSeconds: row.tokenAgeAtEntrySeconds,
        venue: row.entryVenue,
        solIn: lamportsToSol(row.solIn).toNumber(),
        stillIn: lamportsToSol(row.basisRemaining).toNumber(),
        roi: row.roi === null ? null : Number(row.roi),
      },
    ]),
  );
}

/** A trade that still holds tokens. */
export type OpenPosition = { tradeId: number; name: string; openedAt: string; /** In SOL: all that was put in, what came back, and what the tokens still held cost. */ solIn: string; solOut: string; basisRemaining: string };

/** Every open trade, the largest amount still in first. */
export function openSolanaPositions(): OpenPosition[] {
  return getDb()
    .select({ position: solanaPositions, instrument: trades.instrument })
    .from(solanaPositions)
    .innerJoin(trades, eq(trades.id, solanaPositions.tradeId))
    .where(and(eq(solanaPositions.status, "open"), isNull(trades.deletedAt)))
    .orderBy(desc(solanaPositions.basisRemaining), desc(solanaPositions.openedAt))
    .all()
    .map(({ position, instrument }) => ({
      tradeId: position.tradeId,
      name: instrument ?? "Token",
      openedAt: position.openedAt.toISOString(),
      solIn: solText(position.solIn),
      solOut: solText(position.solOut),
      basisRemaining: solText(position.basisRemaining),
    }));
}

export type SolanaTotals = {
  /** Net in euro over the trades with a result. Null when a rate is missing. */
  eurNet: string | null;
  /** Fees that belong to no trade, in SOL: failed attempts and getting deposits back. */
  otherFees: string;
};

/** What the stats of a range add for Solana. */
export function solanaTotals(tradeIds: number[], { start, end }: { start: Date; end: Date }): SolanaTotals {
  const db = getDb();
  const decided = tradeIds.length === 0 ? [] : db.select().from(solanaPositions).where(and(inArray(solanaPositions.tradeId, tradeIds), isNotNull(solanaPositions.outcome))).all();
  const eur = inEuro(decided, linkedEvents(decided.map((position) => position.positionKey)));
  const inRange = and(gte(solanaEvents.blockTime, start), lt(solanaEvents.blockTime, end));
  const attempts = db
    .select({ event: solanaEvents })
    .from(solanaEvents)
    .leftJoin(solanaPositionEvents, eq(solanaPositionEvents.eventId, solanaEvents.id))
    .where(and(inRange, eq(solanaEvents.kind, "FAILED_SWAP"), isNull(solanaPositionEvents.eventId)))
    .all();
  const reclaims = db.select({ event: solanaEvents }).from(solanaEvents).where(and(inRange, eq(solanaEvents.kind, "RENT_RECLAIM"))).all();
  return {
    eurNet: decided.length === 0 ? null : euroText(sumEur([...eur.values()].map((one) => one.netPnl))),
    otherFees: solText(sumBig([...attempts, ...reclaims].map(({ event }) => eventFees(event)))),
  };
}
