// Splits: an amount in cents divided over a group's parts. Fixed amounts come off first, in their order, and the percentages share what is left.

export const PART_KINDS = ["percent", "fixed"] as const;
export type PartKind = (typeof PART_KINDS)[number];

/** value: cents, or hundredths of a percent. */
export type SplitPart = { name: string; kind: PartKind; value: number };
/** What a part got, in cents. */
export type PartAmount = { name: string; minor: number };
export type SplitResult = {
  /** In the group's order. short: what a fixed amount is missing. */
  parts: (PartAmount & { short: number })[];
  /** What no part takes. */
  left: number;
};

/** 100%, in hundredths of a percent. */
export const WHOLE = 10_000;
export const MAX_PARTS = 12;
/** What the rest is called, so no part can be. */
export const LEFT_OVER = "Left over";

export const percentTaken = (parts: Pick<SplitPart, "kind" | "value">[]) => parts.reduce((sum, part) => (part.kind === "percent" ? sum + part.value : sum), 0);

/** Every cent ends up somewhere: the ones that don't divide go to the largest percentage. */
export function splitAmount(amountMinor: number, parts: SplitPart[]): SplitResult {
  let rest = amountMinor;
  const fixed = parts.map(({ kind, value }) => {
    if (kind !== "fixed") return 0;
    const taken = Math.min(value, rest);
    rest -= taken;
    return taken;
  });
  const shared = Math.round((rest * percentTaken(parts)) / WHOLE);
  const amounts = parts.map(({ kind, value }, index) => (kind === "fixed" ? fixed[index] : Math.floor((rest * value) / WHOLE)));
  const percents = parts.flatMap(({ kind, value }, index) => (kind === "percent" ? [{ index, value }] : []));
  if (percents.length > 0) {
    const largest = percents.reduce((best, one) => (one.value > best.value ? one : best));
    amounts[largest.index] += shared - percents.reduce((sum, { index }) => sum + amounts[index], 0);
  }
  return {
    parts: parts.map(({ name, kind, value }, index) => ({ name, minor: amounts[index], short: kind === "fixed" ? value - amounts[index] : 0 })),
    left: rest - shared,
  };
}

/** "12.5%" for 1250. */
export const formatPercent = (value: number) => `${value / 100}%`;
