import type Decimal from "decimal.js";
import { pctToFraction, ratio, toDecimal } from "@/lib/solana/decimal";
import { LAMPORTS_PER_SOL, mulDiv } from "@/lib/solana/lamports";
import type { Venue } from "@/lib/solana/parser/types";
import type { EngineEvent, EngineSettings, Position, PositionLink, PositionOutcome, PositionStatus } from "./types";

/** Running state of one position while the engine replays events. */
export interface PositionAcc {
  key: string;
  mint: string;
  openEvent: EngineEvent;
  reentryOf: string | null;
  status: PositionStatus;
  closedAt: Date | null;
  qty: bigint;
  basis: bigint;
  peakQty: bigint;
  peakCapital: bigint;
  realised: bigint;
  buyCount: number;
  sellCount: number;
  failedCount: number;
  qtyBought: bigint;
  qtySold: bigint;
  solIn: bigint;
  solOut: bigint;
  feeNetwork: bigint;
  feePriority: bigint;
  feeTip: bigint;
  feePlatform: bigint;
  feeFailed: bigint;
  rentPaid: bigint;
  rentRefunded: bigint;
  entryVenue: Venue;
  decimals: number | null;
  /** SOL leg and token amount of the latest fill, i.e. its price. */
  lastFill: { sol: bigint; qty: bigint } | null;
  /** Its own key plus every key merged into it; corrections may name any of them. */
  aliases: string[];
  /** Events that moved its tokens (fills and transfers), used to match rent by token account. */
  events: EngineEvent[];
  /** Basis written off at the latest close, and the qty held then, so a MERGE can reopen it. */
  writtenOff: bigint;
  closeQty: bigint;
  flags: Record<string, unknown>;
  links: PositionLink[];
}

export function newAcc(key: string, open: EngineEvent, reentryOf: string | null): PositionAcc {
  return {
    key,
    aliases: [key],
    events: [],
    writtenOff: 0n,
    closeQty: 0n,
    mint: open.mint!,
    openEvent: open,
    reentryOf,
    status: "open",
    closedAt: null,
    qty: 0n,
    basis: 0n,
    peakQty: 0n,
    peakCapital: 0n,
    realised: 0n,
    buyCount: 0,
    sellCount: 0,
    failedCount: 0,
    qtyBought: 0n,
    qtySold: 0n,
    solIn: 0n,
    solOut: 0n,
    feeNetwork: 0n,
    feePriority: 0n,
    feeTip: 0n,
    feePlatform: 0n,
    feeFailed: 0n,
    rentPaid: 0n,
    rentRefunded: 0n,
    entryVenue: open.venue,
    decimals: open.tokenDecimals,
    lastFill: null,
    flags: {},
    links: [],
  };
}

/** Chain order: (slot, signature, event_index). */
export function compareEvents(a: EngineEvent, b: EngineEvent): number {
  if (a.slot !== b.slot) return a.slot < b.slot ? -1 : 1;
  if (a.signature !== b.signature) return a.signature < b.signature ? -1 : 1;
  return a.eventIndex - b.eventIndex;
}

/** Every fee component of an event, summed. */
export const eventFee = (e: EngineEvent): bigint => e.networkBaseFee + e.priorityFee + e.tip + e.platformFee;

export function addFees(acc: PositionAcc, e: EngineEvent): void {
  acc.feeNetwork += e.networkBaseFee;
  acc.feePriority += e.priorityFee;
  acc.feeTip += e.tip;
  acc.feePlatform += e.platformFee;
}

/** Links `e` to the position; the links table allows one role per (position, event), so the first one wins. */
export function link(acc: PositionAcc, e: EngineEvent, role: PositionLink["role"]): void {
  if (!acc.links.some((l) => l.parsedEventId === e.id)) acc.links.push({ parsedEventId: e.id, role });
}

/**
 * Removes `q` tokens at average cost and returns the basis they take. Removing everything (or more than we know of)
 * takes the whole remaining basis, so no lamport is lost to rounding.
 */
export function removeAtCost(acc: PositionAcc, q: bigint): bigint {
  let costOut: bigint;
  if (q >= acc.qty) {
    if (q > acc.qty && !acc.flags.zero_cost_basis) acc.flags.oversold = true;
    costOut = acc.basis;
    acc.qty = 0n;
  } else {
    costOut = mulDiv(acc.basis, q, acc.qty);
    acc.qty -= q;
  }
  acc.basis -= costOut;
  return costOut;
}

/** Adds `amount` to a flag that holds a running bigint total as a string. */
export function addFlag(flags: Record<string, unknown>, name: string, amount: bigint): void {
  const prev = typeof flags[name] === "string" ? BigInt(flags[name]) : 0n;
  flags[name] = (prev + amount).toString();
}

/**
 * True when what is left is dust: at most `dustPct` of the peak quantity, or worth less than `dustSolLamports` at
 * the latest fill price.
 */
export function isDust(acc: PositionAcc, settings: EngineSettings): boolean {
  if (acc.qty <= 0n) return true;
  if (toDecimal(acc.qty).lte(pctToFraction(settings.dustPct).mul(acc.peakQty.toString()))) return true;
  const fill = acc.lastFill;
  return fill !== null && fill.qty > 0n && acc.qty * fill.sol < settings.dustSolLamports * fill.qty;
}

export function outcomeFor(roi: Decimal | null, breakevenPct: Decimal): PositionOutcome | null {
  if (roi === null) return null;
  const band = pctToFraction(breakevenPct);
  if (roi.gt(band)) return "win";
  if (roi.lt(band.neg())) return "loss";
  return "breakeven";
}

const seconds = (from: Date, to: Date): number => Math.floor((to.getTime() - from.getTime()) / 1000);

/** SOL per whole token for `sol` lamports paid for `qtyRaw` raw units. */
function pricePerToken(sol: bigint, qtyRaw: bigint, decimals: number | null): Decimal | null {
  if (decimals === null) return null;
  return ratio(toDecimal(sol).mul(toDecimal(10).pow(decimals)), toDecimal(qtyRaw).mul(LAMPORTS_PER_SOL.toString()));
}

/** Market cap in SOL: the raw-unit price times the raw supply, so decimals cancel out. */
function marketCap(sol: bigint, qtyRaw: bigint, supplyRaw: bigint | null): Decimal | null {
  if (supplyRaw === null) return null;
  return ratio(toDecimal(sol).mul(supplyRaw.toString()), toDecimal(qtyRaw).mul(LAMPORTS_PER_SOL.toString()));
}

export function finalise(acc: PositionAcc, settings: EngineSettings): Position {
  const token = settings.tokens?.[acc.mint];
  const decimals = acc.decimals ?? token?.decimals ?? null;
  const supply = token?.supplyRaw ?? null;
  const openedAt = acc.openEvent.blockTime;
  const feesTotal = acc.feeNetwork + acc.feePriority + acc.feeTip + acc.feePlatform + acc.feeFailed;
  const netPnl = acc.realised - feesTotal;
  // Tokens transferred out left without a price, so a transferred position has no ROI or outcome.
  const roi = acc.status === "open" || acc.status === "transferred" ? null : ratio(netPnl, acc.solIn);

  return {
    positionKey: acc.key,
    walletId: settings.walletId,
    mint: acc.mint,
    status: acc.status,
    reentryOf: acc.reentryOf,
    openedAt,
    closedAt: acc.closedAt,
    holdingSeconds: acc.closedAt ? seconds(openedAt, acc.closedAt) : null,
    buyCount: acc.buyCount,
    sellCount: acc.sellCount,
    failedCount: acc.failedCount,
    qtyBoughtRaw: acc.qtyBought,
    qtySoldRaw: acc.qtySold,
    qtyHeldRaw: acc.qty,
    solIn: acc.solIn,
    solOut: acc.solOut,
    basisRemaining: acc.basis,
    peakCapital: acc.peakCapital,
    avgEntryPrice: pricePerToken(acc.solIn, acc.qtyBought, decimals),
    avgExitPrice: pricePerToken(acc.solOut, acc.qtySold, decimals),
    entryMcSol: marketCap(acc.solIn, acc.qtyBought, supply),
    exitMcSol: marketCap(acc.solOut, acc.qtySold, supply),
    feeNetwork: acc.feeNetwork,
    feePriority: acc.feePriority,
    feeTip: acc.feeTip,
    feePlatform: acc.feePlatform,
    feeFailed: acc.feeFailed,
    feesTotal,
    grossPnl: acc.realised,
    netPnl,
    roi,
    outcome: outcomeFor(roi, settings.breakevenPct),
    rentPaid: acc.rentPaid,
    rentRefunded: acc.rentRefunded,
    entryVenue: acc.entryVenue,
    tokenAgeAtEntrySeconds: token?.chainCreatedAt ? seconds(token.chainCreatedAt, openedAt) : null,
    flags: acc.flags,
    links: acc.links,
  };
}
