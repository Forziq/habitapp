export const LAMPORTS_PER_SOL = 1_000_000_000n;

export function sumBig(values: Iterable<bigint>): bigint {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}

export const maxBig = (a: bigint, b: bigint): bigint => (a > b ? a : b);
export const minBig = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const absBig = (a: bigint): bigint => (a < 0n ? -a : a);

/** `a × b ÷ c`, truncated toward zero. Throws on `c = 0`. */
export function mulDiv(a: bigint, b: bigint, c: bigint): bigint {
  if (c === 0n) throw new RangeError("mulDiv: division by zero");
  return (a * b) / c;
}
