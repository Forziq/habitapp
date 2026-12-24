// Ways to group Solana trades that other markets don't have: how long they were held, how old the
// token was and where it was bought. All of them come from the chain.
import { group, type StatGroup, type StatTrade } from "@/lib/trading";
import type { Venue } from "./parser/types";

export type SolanaStatTrade = StatTrade & { holdSeconds: number | null; ageSeconds: number | null; venue: Venue };

export type SolanaGroups = { byHold: StatGroup[]; byAge: StatGroup[]; byVenue: StatGroup[] };

export const VENUE_LABELS: Record<Venue, string> = { pump_curve: "Bonding curve", pumpswap: "PumpSwap", unknown: "Elsewhere" };

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Bucket = { below: number; label: string };
const HOLDS: Bucket[] = [
  { below: MINUTE, label: "Under 1 min" },
  { below: 5 * MINUTE, label: "1–5 min" },
  { below: 15 * MINUTE, label: "5–15 min" },
  { below: HOUR, label: "15–60 min" },
  { below: 4 * HOUR, label: "1–4 h" },
  { below: Infinity, label: "Over 4 h" },
];
const AGES: Bucket[] = [
  { below: 5 * MINUTE, label: "Under 5 min old" },
  { below: 30 * MINUTE, label: "5–30 min old" },
  { below: 2 * HOUR, label: "30 min–2 h old" },
  { below: DAY, label: "2–24 h old" },
  { below: Infinity, label: "Over a day old" },
];

/** Each range with what fits under a column of a chart. */
export const HOLD_NAMES = [["Under 1 min", "<1 min"], ["1–5 min", "1–5"], ["5–15 min", "5–15"], ["15–60 min", "15–60"], ["1–4 h", "1–4 h"], ["Over 4 h", ">4 h"]] as const;
export const AGE_NAMES = [["Under 5 min old", "<5 min"], ["5–30 min old", "5–30"], ["30 min–2 h old", "30m–2h"], ["2–24 h old", "2–24 h"], ["Over a day old", ">1 day"]] as const;

function bucketed(buckets: Bucket[], seconds: number | null) {
  if (seconds === null) return { key: "", label: "Not known" };
  const { label } = buckets.find(({ below }) => seconds < below)!;
  return { key: label, label };
}
const order = (buckets: Bucket[]) => [...buckets.map(({ label }) => label), ""];

/** Only trades with a result. */
export function solanaGroups(trades: SolanaStatTrade[]): SolanaGroups {
  const closed = trades.filter((trade) => trade.net !== null);
  return {
    byHold: group(closed, (trade) => [bucketed(HOLDS, trade.holdSeconds)], order(HOLDS)),
    byAge: group(closed, (trade) => [bucketed(AGES, trade.ageSeconds)], order(AGES)),
    byVenue: group(closed, (trade) => [{ key: trade.venue, label: VENUE_LABELS[trade.venue] }]),
  };
}
