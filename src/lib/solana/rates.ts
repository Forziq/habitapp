/** Pure helpers for fetching SOL/EUR minute rates: which windows to ask for and which candle a minute uses. */

export const MINUTE_MS = 60_000;
/** A minute with no candle of its own uses the nearest candle at most this many minutes away. */
export const NEAREST_MINUTES = 5;
/**
 * A minute older than this has its final rate row: the candle, or `rate = null` when none exists within
 * ±`NEAREST_MINUTES`. Younger minutes may still get their candle.
 */
export const RATE_SETTLED_MS = (60 + NEAREST_MINUTES) * MINUTE_MS;

export const floorMinute = (d: Date): Date => new Date(Math.floor(d.getTime() / MINUTE_MS) * MINUTE_MS);

export interface RateWindow {
  from: Date;
  to: Date;
  minutes: Date[];
}

/**
 * Groups sorted, whole minutes into request windows of at most `maxCandles` candles. Each window reaches
 * `NEAREST_MINUTES` before its first and after its last minute, so the fallback candle is always in the response.
 */
export function planWindows(minutes: readonly Date[], maxCandles: number): RateWindow[] {
  const span = (maxCandles - 1) * MINUTE_MS;
  const pad = NEAREST_MINUTES * MINUTE_MS;
  const windows: RateWindow[] = [];
  for (const m of minutes) {
    const last = windows.at(-1);
    if (last && m.getTime() + pad <= last.from.getTime() + span) {
      last.minutes.push(m);
      last.to = new Date(m.getTime() + pad);
      continue;
    }
    windows.push({ from: new Date(m.getTime() - pad), to: new Date(m.getTime() + pad), minutes: [m] });
  }
  return windows;
}

/** The candle of `minute`, else the nearest within ±`NEAREST_MINUTES` (the earlier one on a tie), else null. */
export function nearestCandle<T extends { at: Date }>(candles: readonly T[], minute: Date): T | null {
  let best: T | null = null;
  let bestGap = Infinity;
  for (const c of candles) {
    const gap = Math.abs(c.at.getTime() - minute.getTime());
    if (gap > NEAREST_MINUTES * MINUTE_MS) continue;
    if (gap < bestGap || (gap === bestGap && best !== null && c.at < best.at)) {
      best = c;
      bestGap = gap;
    }
  }
  return best;
}
