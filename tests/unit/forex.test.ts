import { describe, expect, it } from "vitest";
import { forexPnl, formatPips, parsePair, tradePips, typedPrice } from "@/lib/forex";

describe("parsePair", () => {
  it("reads pairs as platforms write them", () => {
    const eurusd = { base: "EUR", quote: "USD", pip: 0.0001 };
    for (const name of ["EURUSD", "eur/usd", " EUR_USD", "EURUSD.r", "EURUSDm"]) expect(parsePair(name)).toEqual(eurusd);
    expect(parsePair("GBPJPY")).toEqual({ base: "GBP", quote: "JPY", pip: 0.01 });
  });

  it("knows what isn't a pair", () => {
    for (const name of ["", "MES", "XAUUSD", "US30", "EUREUR", "NQ 03-27"]) expect(parsePair(name)).toBeNull();
  });
});

const long = { instrument: "EURUSD", direction: "long" as const, entryPrice: "1.08450", exitPrice: "1.08700", stopPrice: "1.08350", targetPrice: "1.08850" };

describe("tradePips", () => {
  it("measures the result, risk and target in the trade's favour", () => {
    expect(tradePips(long)).toEqual({ result: 25, risk: 10, target: 40 });
    expect(tradePips({ ...long, direction: "short", stopPrice: "1.08650", targetPrice: "1.08050" })).toEqual({ result: -25, risk: 20, target: 40 });
  });

  it("uses the second decimal for yen, and tenths of a pip", () => {
    expect(tradePips({ ...long, instrument: "USDJPY", entryPrice: "150.120", exitPrice: "150.455", stopPrice: null, targetPrice: null })).toEqual({ result: 33.5, risk: null, target: null });
  });

  it("is null for an instrument that isn't a pair", () => {
    expect(tradePips({ ...long, instrument: "XAUUSD" })).toBeNull();
  });
});

describe("forexPnl", () => {
  const trade = { ...long, size: "0.50", currency: "USD" };

  it("works out P&L when the account is in the quote currency", () => {
    // 25 pips × 50,000 units × 0.0001.
    expect(forexPnl(trade)).toBe(12500);
    expect(forexPnl({ ...trade, direction: "short" })).toBe(-12500);
    expect(forexPnl({ ...trade, exitPrice: trade.entryPrice })).toBe(0);
    expect(forexPnl({ ...trade, size: "0.01", exitPrice: "1.08451" })).toBe(1);
  });

  it("converts at the exit when the account is in the base currency", () => {
    // 0.335 yen × 100,000 = ¥33,500, at 150.455.
    expect(forexPnl({ instrument: "USDJPY", direction: "long", entryPrice: "150.120", exitPrice: "150.455", size: "1", currency: "USD" })).toBe(22266);
  });

  it("doesn't guess: open trades, a third currency and other instruments have none", () => {
    expect(forexPnl({ ...trade, exitPrice: null })).toBeNull();
    expect(forexPnl({ ...trade, currency: "GBP" })).toBeNull();
    expect(forexPnl({ ...trade, instrument: "XAUUSD" })).toBeNull();
  });
});

it("formats pips and reads typed prices", () => {
  expect([formatPips(25), formatPips(-3.25), formatPips(0)]).toEqual(["+25.0 pips", "−3.3 pips", "0.0 pips"]);
  expect([typedPrice("1.0845"), typedPrice("1.08x"), typedPrice(""), typedPrice("0")]).toEqual(["1.0845", null, null, null]);
});
