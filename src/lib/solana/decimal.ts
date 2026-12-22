import Decimal from "decimal.js";
import { LAMPORTS_PER_SOL } from "./lamports";

// Wide enough that the ratios of lamports and raw token amounts stay exact to numeric(38,18).
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_EVEN });

export const toDecimal = (value: bigint | number | string | Decimal): Decimal => new D(value.toString());

/** `num ÷ den`, or null when `den` is zero. */
export function ratio(num: bigint | Decimal, den: bigint | Decimal): Decimal | null {
  const d = toDecimal(den);
  return d.isZero() ? null : toDecimal(num).div(d);
}

export const lamportsToSol = (lamports: bigint): Decimal => toDecimal(lamports).div(LAMPORTS_PER_SOL.toString());

/** A SOL amount such as `"0.001"` as lamports; fractions of a lamport are truncated. */
export const solToLamports = (sol: string | Decimal): bigint =>
  BigInt(toDecimal(sol).mul(LAMPORTS_PER_SOL.toString()).toDecimalPlaces(0, Decimal.ROUND_DOWN).toFixed(0));

/** A setting such as `1` (meaning 1%) as the fraction `0.01`. */
export const pctToFraction = (pct: Decimal): Decimal => toDecimal(pct).div(100);
