/** Index of the largest weight; the first one wins a tie. -1 for an empty list. */
export function largestIndex(weights: readonly bigint[]): number {
  let best = -1;
  weights.forEach((w, i) => {
    if (best < 0 || w > weights[best]!) best = i;
  });
  return best;
}

/**
 * Splits an integer `total` across `weights` in proportion, rounding each share toward zero. The remainder goes to
 * the largest weight (first on ties), so the shares always sum to `total`. With no positive weight, the first
 * entry takes everything.
 */
export function allocateProRata(total: bigint, weights: readonly bigint[]): bigint[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((a, w) => a + (w > 0n ? w : 0n), 0n);
  const shares = weights.map((w) => (sum > 0n && w > 0n ? (total * w) / sum : 0n));
  const target = sum > 0n ? largestIndex(weights) : 0;
  shares[target] = shares[target]! + total - shares.reduce((a, s) => a + s, 0n);
  return shares;
}
