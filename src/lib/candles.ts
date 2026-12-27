// The market around a forex trade, as candles: which ones to fetch for it, and where they go on the page.
import { spread } from "./trade-charts";
import { parsePair } from "./forex";
import type { Direction } from "./trading";

/** When it opened (ms), then its open, high, low and close. */
export type Candle = [at: number, open: number, high: number, low: number, close: number];
export type CandleSpan = { ticker: string; /** Of one candle. */ minutes: number; from: number; to: number };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Up to this long held, candles of so many minutes: a trade is always a handful of them, never a hundred. */
const SIZES: [held: number, minutes: number][] = [[25 * MINUTE, 1], [4 * HOUR, 5], [14 * HOUR, 15], [4 * DAY, 60]];
const LONGEST = 240;
const BEFORE = 60;
const AFTER = 24;

/** What the price feed calls it. Null for what it hasn't got candles for. */
export function tickerOf(instrument: string): string | null {
  const metal = instrument.trim().toUpperCase().match(/^(XAU|XAG)[/_\- ]?USD/);
  if (metal) return `C:${metal[1]}USD`;
  const pair = parsePair(instrument);
  return pair && `C:${pair.base}${pair.quote}`;
}

export function candleSpan({ instrument, entryAt, exitAt }: { instrument: string; entryAt: number; exitAt: number }): CandleSpan | null {
  const ticker = tickerOf(instrument);
  if (!ticker || exitAt < entryAt) return null;
  const minutes = SIZES.find(([held]) => exitAt - entryAt <= held)?.[1] ?? LONGEST;
  const size = minutes * MINUTE;
  return { ticker, minutes, from: Math.floor(entryAt / size) * size - BEFORE * size, to: Math.floor(exitAt / size) * size + AFTER * size };
}

/** The same trade with other times or another pair needs others. */
export const spanKey = ({ ticker, minutes, from, to }: CandleSpan): string => [ticker, minutes, from, to].join("|");

/** The free feed gives a day once it's over, so nothing is asked for before the next one has begun. */
export const readyAt = ({ to }: CandleSpan): number => (Math.floor(to / DAY) + 1) * DAY + HOUR;

export const sizeWords = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${minutes / 60} h`);

type Level = { name: "Target" | "Exit" | "Entry" | "Stop"; price: string; y: number; labelY: number };
export type CandleChart = {
  candles: { x: number; up: boolean; high: number; low: number; top: number; height: number }[];
  /** Of a body. */
  width: number;
  levels: Level[];
  /** Where the levels start: before it the trade wasn't there. */
  entry: { x: number; y: number };
  exit: { x: number; y: number; won: boolean | null } | null;
  times: { x: number; at: number }[];
  right: number;
};

/** shown: how many candles before the entry and after the exit fit. */
export function candleChart({ candles, minutes, entryAt, exitAt, direction, prices, width, height, shown }: {
  candles: Candle[];
  minutes: number;
  entryAt: number;
  exitAt: number;
  direction: Direction;
  prices: { entry: string; exit: string | null; stop: string | null; target: string | null };
  width: number;
  height: number;
  shown: { before: number; after: number };
}): CandleChart | null {
  const size = minutes * MINUTE;
  const inside = (at: number) => candles.findLastIndex(([start]) => start <= at);
  const [first, last] = [inside(entryAt), inside(exitAt)];
  if (first < 0) return null;
  const start = Math.max(0, first - shown.before);
  const seen = candles.slice(start, last + shown.after + 1);
  // A gap in the feed at the trade itself: these aren't the candles it was taken on.
  if (seen.length < 5 || entryAt - candles[first][0] > size * 3) return null;

  const named = ([["Target", prices.target], ["Exit", prices.exit], ["Entry", prices.entry], ["Stop", prices.stop]] as const).flatMap(([name, price]) => (price === null ? [] : [{ name, price }]));
  const values = [...seen.flatMap(([, , high, low]) => [high, low]), ...named.map((one) => Number(one.price))];
  const [highest, lowest] = [Math.max(...values), Math.min(...values)];
  if (highest === lowest) return null;
  const [top, bottom] = [14, height - 26];
  const down = (price: number) => Math.round((top + ((highest - price) / (highest - lowest)) * (bottom - top)) * 10) / 10;
  // Room for the longest label, so no line runs into it.
  const right = width - 104;
  const step = right / seen.length;
  const across = (index: number) => Math.round((index - start + 0.5) * step * 10) / 10;

  const levels: Level[] = named.map((one) => ({ ...one, y: down(Number(one.price)), labelY: 0 })).sort((a, b) => a.y - b.y);
  spread(levels.map((level) => ({ x: level.y - 7, width: 14 })), 2, 2, bottom + 8).forEach((place, i) => (levels[i].labelY = place.x + place.width - 3));
  const gained = prices.exit === null ? 0 : (Number(prices.exit) - Number(prices.entry)) * (direction === "long" ? 1 : -1);
  const times = [start, first, last].map((index) => ({ x: across(index), at: index === first ? entryAt : index === last ? exitAt : candles[index][0] })).filter((one, i, all) => i === 0 || one.x - all[i - 1].x > 40);
  return {
    candles: seen.map(([, open, high, low, close], i) => {
      const [a, b] = [down(open), down(close)];
      return { x: across(start + i), up: close >= open, high: down(high), low: down(low), top: Math.min(a, b), height: Math.max(1, Math.abs(a - b)) };
    }),
    width: Math.max(1.4, Math.round(step * 0.64 * 10) / 10),
    levels,
    entry: { x: across(first), y: down(Number(prices.entry)) },
    exit: prices.exit === null ? null : { x: across(last), y: down(Number(prices.exit)), won: gained === 0 ? null : gained > 0 },
    times,
    right,
  };
}
