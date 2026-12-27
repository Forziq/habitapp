import { describe, expect, it } from "vitest";
import { candleChart, candleSpan, readyAt, sizeWords, spanKey, tickerOf, type Candle } from "@/lib/candles";

const at = (time: string) => Date.parse(`2026-12-24T${time}:00Z`);

describe("candles around a trade", () => {
  it("knows pairs and metals by the feed's names", () => {
    expect(["GBPJPY", "gbp/jpy", "EURUSD.r", "XAUUSD", "XAU/USD", "MES", "US30"].map(tickerOf)).toEqual(["C:GBPJPY", "C:GBPJPY", "C:EURUSD", "C:XAUUSD", "C:XAUUSD", null, null]);
  });

  it("takes smaller candles for a shorter trade, with some before and after", () => {
    const span = candleSpan({ instrument: "GBPJPY", entryAt: at("15:47"), exitAt: at("16:54") })!;
    expect(span).toMatchObject({ ticker: "C:GBPJPY", minutes: 5, from: at("10:45"), to: at("18:50") });
    const size = (exit: string) => candleSpan({ instrument: "GBPJPY", entryAt: at("01:00"), exitAt: Date.parse(exit) })!.minutes;
    expect([size("2026-12-24T01:09:00Z"), size("2026-12-24T09:00:00Z"), size("2026-12-26T01:00:00Z"), size("2027-01-20T01:00:00Z")]).toEqual([1, 15, 60, 240]);
    expect(candleSpan({ instrument: "MES", entryAt: at("15:47"), exitAt: at("16:54") })).toBeNull();
    expect(spanKey(span)).not.toBe(spanKey(candleSpan({ instrument: "GBPJPY", entryAt: at("15:30"), exitAt: at("16:54") })!));
    expect([sizeWords(5), sizeWords(240)]).toEqual(["5 min", "4 h"]);
  });

  it("waits until the day is over", () => {
    const day = (exit: string) => new Date(readyAt(candleSpan({ instrument: "GBPJPY", entryAt: at("15:47"), exitAt: Date.parse(exit) })!)).toISOString();
    expect(day("2026-12-24T16:54:00Z")).toBe("2026-12-25T01:00:00.000Z");
    // The candles after it run into the next day.
    expect(day("2026-12-24T23:30:00Z")).toBe("2026-12-26T01:00:00.000Z");
  });

  const candles = Array.from({ length: 100 }, (_, i): Candle => [at("10:00") + i * 300_000, 207 + i / 100, 207.02 + i / 100, 206.99 + i / 100, 207.01 + i / 100]);
  const chart = (over: Partial<Parameters<typeof candleChart>[0]> = {}) =>
    candleChart({ candles, minutes: 5, entryAt: at("13:02"), exitAt: at("14:01"), direction: "long", prices: { entry: "207.36", exit: "207.48", stop: "207.30", target: "207.60" }, width: 362, height: 270, shown: { before: 24, after: 10 }, ...over });

  it("draws the ones around it, with higher prices higher", () => {
    const { candles: drawn, entry, exit, levels, right } = chart()!;
    expect(drawn).toHaveLength(24 + 12 + 10 + 1);
    expect(entry.x).toBe(drawn[24].x);
    expect(exit).toMatchObject({ x: drawn[36].x, won: true });
    expect(levels.map((level) => level.name)).toEqual(["Target", "Exit", "Entry", "Stop"]);
    expect(levels[0].y).toBeLessThan(levels[3].y);
    for (const [i, level] of levels.entries()) if (i > 0) expect(level.labelY - levels[i - 1].labelY).toBeGreaterThanOrEqual(14);
    expect(Math.max(...drawn.map((one) => one.x))).toBeLessThan(right);
    expect(chart({ direction: "short" })!.exit!.won).toBe(false);
  });

  it("draws nothing over a gap in the feed, or without its candles", () => {
    expect(chart({ candles: candles.filter(([t]) => t < at("12:00")) })).toBeNull();
    expect(chart({ candles: [] })).toBeNull();
    expect(chart({ entryAt: at("09:00") })).toBeNull();
  });
});
