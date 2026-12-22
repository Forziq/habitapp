// SOL/EUR minute candles from Coinbase's public market data. No key, and nothing about Egor in the request.
import { z } from "zod";

const URL_BASE = "https://api.exchange.coinbase.com/products/SOL-EUR/candles";
const TIMEOUT_MS = 15_000;
/** Coinbase answers at most this many candles at a time. */
export const MAX_CANDLES = 300;

export class RateProviderError extends Error {}

/** [time, low, high, open, close, volume] */
const candle = z.tuple([z.number().int(), z.number(), z.number(), z.number(), z.number().positive(), z.number()]);
export const candlesSchema = z.array(candle);

export type Candle = { at: Date; close: string };

export interface RateProvider {
  candles(from: Date, to: Date): Promise<Candle[]>;
}

export class CoinbaseRates implements RateProvider {
  constructor(private readonly doFetch: typeof fetch = fetch) {}

  async candles(from: Date, to: Date): Promise<Candle[]> {
    let response: Response;
    try {
      response = await this.doFetch(`${URL_BASE}?granularity=60&start=${from.toISOString()}&end=${to.toISOString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new RateProviderError("Coinbase didn't answer.", { cause: error });
    }
    if (!response.ok) throw new RateProviderError(`Coinbase answered ${response.status}.`);
    const parsed = candlesSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new RateProviderError("Coinbase sent something unexpected.");
    return parsed.data.map(([time, , , , close]) => ({ at: new Date(time * 1000), close: String(close) }));
  }
}
