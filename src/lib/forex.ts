// What forex adds to a trade: the pair, its pips, and P&L worked out from the prices.
import { parseDecimal, type Direction } from "./trading";

/** One standard lot, in units of the base currency. */
export const LOT_UNITS = 100_000;

export const CURRENCIES = "USD EUR GBP JPY CHF AUD NZD CAD SEK NOK DKK PLN CZK HUF TRY ZAR MXN SGD HKD CNH".split(" ");
/** Quoted with two decimals fewer, so their pip is the second decimal. */
const BIG_PIP = new Set(["JPY", "HUF"]);

export type Pair = { base: string; quote: string; pip: number };

/** "EURUSD", "eur/usd" and broker names like "EURUSD.r". Null for anything that isn't two currencies (gold, indices). */
export function parsePair(instrument: string): Pair | null {
  const match = instrument.trim().toUpperCase().match(/^([A-Z]{3})[/_\- ]?([A-Z]{3})/);
  if (!match) return null;
  const [, base, quote] = match;
  if (base === quote || !CURRENCIES.includes(base) || !CURRENCIES.includes(quote)) return null;
  return { base, quote, pip: BIG_PIP.has(quote) ? 0.01 : 0.0001 };
}

const round = (value: number, decimals: number) => Number(value.toFixed(decimals)) || 0;

/** Null where a trade hasn't got that detail yet. */
type Prices = { instrument: string | null; direction: Direction | null; entryPrice: string | null; exitPrice: string | null; stopPrice: string | null; targetPrice: string | null };

export type Pips = {
  /** The move from entry to exit, in the trade's favour. Null while open. */
  result: number | null;
  /** Entry to stop, positive when the stop is on the losing side. */
  risk: number | null;
  /** Entry to target. */
  target: number | null;
};

/** A forex trade's distances in pips, to one decimal. Null when the instrument isn't a pair, or without a direction or an entry. */
export function tradePips({ instrument, direction, entryPrice, exitPrice, stopPrice, targetPrice }: Prices): Pips | null {
  const pair = instrument && parsePair(instrument);
  if (!pair || direction === null || entryPrice === null) return null;
  const side = direction === "long" ? 1 : -1;
  const pips = (to: string | null, sign: number) => (to === null ? null : round((sign * (Number(to) - Number(entryPrice))) / pair.pip, 1));
  return { result: pips(exitPrice, side), risk: pips(stopPrice, -side), target: pips(targetPrice, side) };
}

/**
 * P&L before fees in minor units of the account's currency, from the prices and the lots.
 * Null when it can't be known: the trade is open or missing details, or neither side of the pair is the
 * account's currency (that needs another pair's rate at the time).
 */
export function forexPnl(trade: Omit<Prices, "stopPrice" | "targetPrice"> & { size: string | null; currency: string }): number | null {
  const pair = trade.instrument && parsePair(trade.instrument);
  if (!pair || trade.direction === null || trade.entryPrice === null || trade.exitPrice === null || trade.size === null) return null;
  const exit = Number(trade.exitPrice);
  const move = (trade.direction === "long" ? 1 : -1) * (exit - Number(trade.entryPrice));
  const inQuote = move * Number(trade.size) * LOT_UNITS;
  const amount = trade.currency === pair.quote ? inQuote : trade.currency === pair.base ? inQuote / exit : null;
  if (amount === null || !Number.isFinite(amount)) return null;
  // Six decimals first, so 12.499999999 from binary fractions rounds as 12.50 would.
  const minor = round(Math.abs(amount) * 100, 6);
  if (minor > Number.MAX_SAFE_INTEGER) return null;
  return Math.sign(amount) * Math.round(minor) || 0;
}

export function formatPips(pips: number): string {
  return `${pips > 0 ? "+" : pips < 0 ? "−" : ""}${Math.abs(pips).toFixed(1)} pips`;
}

/** Typed prices for a preview while the form is being filled in: anything unreadable counts as empty. */
export function typedPrice(raw: string): string | null {
  const decimal = parseDecimal(raw);
  return decimal !== null && Number(decimal) > 0 ? decimal : null;
}
