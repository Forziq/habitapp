// What a trade is worth at a price, in minor units of its account's currency and before fees: at its stop, or
// at the worst and best price it reached.
import { LOT_UNITS, parsePair } from "./forex";
import { pointValue } from "./futures";
import { dailyRate, DEFAULT_POSITION_SIZING, isGold, parseSized, type DailyRates } from "./position-size";
import type { Direction } from "./trading";

export type PricedTrade = {
  source: "futures" | "forex" | "solana";
  instrument: string | null;
  direction: Direction | null;
  entryPrice: string | null;
  exitPrice?: string | null;
  size: string | null;
  currency: string;
  pnlMinor?: number | null;
};

type Known = { /** For a pair in neither of its currencies, and for gold. */ rates?: DailyRates | null; ounces?: number };

/** Null when it can't be known: something is missing, or it's a contract or rate the app doesn't have. */
export function moneyAt(trade: PricedTrade, price: string | number, { rates = null, ounces = Number(DEFAULT_POSITION_SIZING.ounces) }: Known = {}): number | null {
  const { source, instrument, direction, entryPrice, exitPrice, size, currency, pnlMinor } = trade;
  if (direction === null || entryPrice === null || !instrument) return null;
  const side = direction === "long" ? 1 : -1;
  const move = side * (Number(price) - Number(entryPrice));
  // Its own result says best what a point was worth, with the broker's own rate in it.
  const realised = exitPrice != null && pnlMinor != null ? side * (Number(exitPrice) - Number(entryPrice)) : 0;
  const pair = source === "forex" ? parsePair(instrument) : null;
  if (pair && size !== null) {
    if (pair.quote === currency) return Math.round(move * Number(size) * LOT_UNITS * 100);
    if (pair.base === currency) return Math.round(((move * Number(size) * LOT_UNITS) / Number(price)) * 100);
  }
  if (source === "futures" && size !== null && currency === "USD") {
    const point = pointValue(instrument);
    if (point !== null) return Math.round(move * Number(size) * point * 100);
  }
  if (Math.abs(realised) > 1e-9 && pnlMinor != null && Math.sign(pnlMinor) === Math.sign(realised)) return Math.round((move / realised) * pnlMinor);
  const sized = source === "forex" ? parseSized(instrument) : null;
  if (!sized || size === null) return null;
  const rate = sized.quote === currency ? 1 : dailyRate(sized.quote, currency, rates);
  return rate === null ? null : Math.round(move * Number(size) * (isGold(sized) ? ounces : LOT_UNITS) * rate * 100);
}

/** What it loses at its stop. Null when that can't be known, 0 when the stop is past the entry. */
export function lossAtStop(trade: PricedTrade & { stopPrice: string | null }, known: Known = {}): number | null {
  if (trade.stopPrice === null) return null;
  const at = moneyAt(trade, trade.stopPrice, known);
  return at === null ? null : Math.max(0, -at);
}
