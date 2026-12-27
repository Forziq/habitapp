// Massive's forex candles, made up: the price walks in a slow wave around 207 for any pair, the same every time.
const MINUTE = 60_000;
const priceAt = (at: number) => 207.2 + 0.18 * Math.sin(at / (47 * MINUTE)) + 0.05 * Math.sin(at / (7 * MINUTE));
const round = (value: number) => Number(value.toFixed(3));

/** Null: another address. */
export function fakeMassive(url: URL): { status: number; body: object } | null {
  const match = url.pathname.match(/^\/v2\/aggs\/ticker\/(C:[A-Z]{6})\/range\/(\d+)\/minute\/(\d+)\/(\d+)$/);
  if (!match) return null;
  const [, ticker, minutes, from, to] = match;
  const size = Number(minutes) * MINUTE;
  const results = [];
  for (let t = Math.ceil(Number(from) / size) * size; t <= Number(to); t += size) {
    const [o, c] = [priceAt(t), priceAt(t + size)];
    results.push({ v: 100, vw: round((o + c) / 2), o: round(o), c: round(c), h: round(Math.max(o, c) + 0.012), l: round(Math.min(o, c) - 0.012), t, n: 100 });
  }
  return { status: 200, body: { ticker, status: "OK", queryCount: results.length, resultsCount: results.length, adjusted: true, results } };
}
