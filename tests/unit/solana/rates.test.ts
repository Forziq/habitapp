import { describe, expect, it } from "vitest";
import candles from "../../fixtures/solana/coinbase-candles.json";
import { floorMinute, nearestCandle, planWindows } from "@/lib/solana/rates";
import { candlesSchema, CoinbaseRates, RateProviderError } from "@/server/sol-rates";

const at = (s: number) => new Date(s * 1000);
const m = (min: number) => new Date(Date.UTC(2026, 8, 1, 12, 0) + min * 60_000);

const fetchReturning = (body: unknown, status = 200) => {
  const urls: string[] = [];
  const fn = (async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fn, urls };
};

describe("Coinbase candles", () => {
  it("parses the documented [time, low, high, open, close, volume] shape and builds the request", async () => {
    const { fn, urls } = fetchReturning(candles);
    const result = await new CoinbaseRates(fn).candles(at(1_790_000_040), at(1_790_000_160));
    expect(result).toEqual([
      { at: at(1_790_000_160), close: "150.25" },
      { at: at(1_790_000_100), close: "149.9" },
      { at: at(1_790_000_040), close: "149.6" },
    ]);
    expect(urls[0]).toBe(
      "https://api.exchange.coinbase.com/products/SOL-EUR/candles?granularity=60&start=2026-09-21T14:14:00.000Z&end=2026-09-21T14:16:00.000Z",
    );
  });

  it("rejects malformed data", async () => {
    expect(candlesSchema.safeParse([[1, 2, 3]]).success).toBe(false);
    expect(candlesSchema.safeParse([[1, 2, 3, 4, "150", 6]]).success).toBe(false);
    expect(candlesSchema.safeParse({ message: "NotFound" }).success).toBe(false);
    await expect(new CoinbaseRates(fetchReturning({ message: "x" }).fn).candles(m(0), m(1))).rejects.toBeInstanceOf(RateProviderError);
    await expect(new CoinbaseRates(fetchReturning([], 429).fn).candles(m(0), m(1))).rejects.toThrow("429");
  });
});

describe("rate windows", () => {
  it("floors to the minute", () => {
    expect(floorMinute(new Date(Date.UTC(2026, 0, 1, 10, 5, 59, 999)))).toEqual(new Date(Date.UTC(2026, 0, 1, 10, 5)));
  });

  it("groups minutes into ≤300-candle windows padded by 5 minutes", () => {
    const windows = planWindows([m(0), m(10), m(289), m(290), m(1000)], 300);
    expect(windows.map((w) => w.minutes.length)).toEqual([3, 1, 1]);
    expect(windows[0]).toMatchObject({ from: m(-5), to: m(294) });
    for (const w of windows) expect((w.to.getTime() - w.from.getTime()) / 60_000).toBeLessThanOrEqual(299);
  });
});

describe("nearest candle", () => {
  const list = [{ at: m(0) }, { at: m(3) }, { at: m(7) }];
  it("prefers the minute's own candle, else the nearest (earlier on a tie)", () => {
    expect(nearestCandle(list, m(3))).toBe(list[1]);
    expect(nearestCandle(list, m(5))).toBe(list[1]);
    expect(nearestCandle(list, m(12))).toBe(list[2]);
  });
  it("gives up beyond ±5 minutes", () => {
    expect(nearestCandle(list, m(13))).toBeNull();
    expect(nearestCandle(list, m(-6))).toBeNull();
    expect(nearestCandle([], m(0))).toBeNull();
  });
});
