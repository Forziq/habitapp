import type Decimal from "decimal.js";
import { lamportsToSol, toDecimal } from "./decimal";
import { absBig } from "./lamports";

/*
 * EUR values are display-only: every SOL leg is converted at the SOL/EUR rate of its own transaction minute, and the
 * EUR P&L is EUR proceeds − EUR cost − EUR fees. A figure with any unknown rate is null, never a partial sum.
 */

export const toEur = (lamports: bigint, rate: Decimal): Decimal => lamportsToSol(lamports).mul(toDecimal(rate));

/** One event linked to a position, with the rate of its minute (null when unknown). */
export interface EurEvent {
  role: "fill" | "failed" | "rent_paid" | "rent_refund";
  kind: string;
  swapSol: bigint;
  /** Network + priority + tip + platform fee. */
  fee: bigint;
  rate: Decimal | null;
}

/** The lamport totals the engine stored for the position; EUR figures must add up to the same lamports. */
export interface PositionLamports {
  solIn: bigint;
  solOut: bigint;
  feesTotal: bigint;
  netPnl: bigint;
  /** Null while open or for transferred positions: they have no decided P&L. */
  outcome: string | null;
}

export interface PositionEur {
  solIn: Decimal | null;
  solOut: Decimal | null;
  fees: Decimal | null;
  netPnl: Decimal | null;
}

/** Converts `amount` of each item at its rate; null if a rate is missing or the lamports don't match `expected`. */
function convert(items: { amount: bigint; rate: Decimal | null }[], expected: bigint): Decimal | null {
  let lamports = 0n;
  let eur = toDecimal(0);
  for (const { amount, rate } of items) {
    if (amount === 0n) continue;
    if (rate === null) return null;
    lamports += amount;
    eur = eur.add(toEur(amount, rate));
  }
  return lamports === expected ? eur : null;
}

export function positionEur(p: PositionLamports, events: readonly EurEvent[]): PositionEur {
  const fills = events.filter((e) => e.role === "fill");
  const solIn = convert(fills.filter((e) => e.kind === "BUY").map((e) => ({ amount: absBig(e.swapSol), rate: e.rate })), p.solIn);
  const solOut = convert(fills.filter((e) => e.kind === "SELL").map((e) => ({ amount: e.swapSol, rate: e.rate })), p.solOut);
  const fees = convert(
    events.filter((e) => e.role === "fill" || e.role === "failed").map((e) => ({ amount: e.fee, rate: e.rate })),
    p.feesTotal,
  );
  // Only when the stored P&L is exactly proceeds − cost − fees (e.g. not after a transfer out) does the EUR P&L follow.
  const decided = p.outcome !== null && p.netPnl === p.solOut - p.solIn - p.feesTotal;
  const netPnl = decided && solIn && solOut && fees ? solOut.sub(solIn).sub(fees) : null;
  return { solIn, solOut, fees, netPnl };
}

/** Sum of EUR values; null when any of them is unknown. */
export function sumEur(values: Iterable<Decimal | null>): Decimal | null {
  let total = toDecimal(0);
  for (const v of values) {
    if (v === null) return null;
    total = total.add(v);
  }
  return total;
}

/** SOL amounts (orphan fees, cashback shares) converted each at its own rate; null when any rate is unknown. */
export function amountsEur(items: readonly { amount: bigint; rate: Decimal | null }[]): Decimal | null {
  return sumEur(items.map((i) => (i.amount === 0n ? toDecimal(0) : i.rate === null ? null : toEur(i.amount, i.rate))));
}
