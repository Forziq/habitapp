import { describe, expect, it } from "vitest";
import { parseSized, positionSize, sideOf, type SizeInput } from "@/lib/position-size";

const daily = { date: "2026-12-22", rates: { USD: 1.069, GBP: 0.836, JPY: 172.84 } };
const base: SizeInput = { instrument: "EURUSD", entryPrice: null, stopPrice: null, distance: "200", balance: "100000", currency: "USD", riskIn: "percent", risk: "2", ounces: "100", rate: null, daily };

function size(change: Partial<SizeInput>) {
  const result = positionSize({ ...base, ...change });
  if (!("size" in result)) throw new Error(result.problem);
  return result.size;
}
const problem = (change: Partial<SizeInput>) => {
  const result = positionSize({ ...base, ...change });
  return "problem" in result ? result.problem : null;
};

describe("parseSized", () => {
  it("reads pairs and gold, however the broker writes them", () => {
    expect(parseSized("eur/usd")).toEqual({ base: "EUR", quote: "USD", pip: 0.0001 });
    for (const name of ["XAUUSD", "xau/usd", "XAUUSD.r", "Gold", "GOLD.m"]) expect(parseSized(name)).toEqual({ base: "XAU", quote: "USD", pip: null });
    expect(parseSized("XAUEUR")).toEqual({ base: "XAU", quote: "EUR", pip: null });
  });

  it("leaves everything else out", () => {
    for (const name of ["", "MES", "US30", "XAU", "XAUXXX", "GOLDMAN", "BTCUSD"]) expect(parseSized(name)).toBeNull();
  });
});

describe("sideOf", () => {
  it("goes by the side the stop is on", () => {
    expect(sideOf("1.0690", "1.0670")).toBe("long");
    expect(sideOf("99.5", "100.25")).toBe("short");
    expect(sideOf("1.07", "1.0700")).toBeNull();
    expect(sideOf("1.07", null)).toBeNull();
  });
});

describe("positionSize", () => {
  it("gives what the usual calculators give", () => {
    // 2 % of $100,000 over 200 pips at $10 a pip.
    expect(size({})).toMatchObject({ lots: 1, units: 100_000, asked: 2000, atRisk: 2000, pips: 200, conversion: null });
  });

  it("measures the stop from the prices, either way round", () => {
    const prices = { distance: null, entryPrice: "1.0690", stopPrice: "1.0670" };
    expect(size(prices)).toMatchObject({ pips: 20, lots: 10 });
    expect(size({ ...prices, entryPrice: "1.0670", stopPrice: "1.0690" })).toMatchObject({ pips: 20, lots: 10 });
    expect(size({ instrument: "USDJPY", distance: null, entryPrice: "150.120", stopPrice: "149.870", currency: "JPY", balance: "1000000", risk: "1" })).toMatchObject({ pips: 25, lots: 0.4 });
  });

  it("rounds down, so it never risks more than asked", () => {
    const sized = size({ currency: "EUR", balance: "10000", risk: "1", distance: null, entryPrice: "1.0690", stopPrice: "1.0670" });
    // $200 a lot is €187.44 at the stop.
    expect(sized.lots).toBe(0.53);
    expect(sized.units).toBe(53_000);
    expect(sized.atRisk).toBeCloseTo(99.34, 2);
    expect(sized.conversion).toEqual({ from: "USD", to: "EUR", rate: expect.closeTo(0.93721, 5), source: "price" });
  });

  it("isn't a hundredth short because of binary fractions", () => {
    for (let hundredths = 1; hundredths <= 500; hundredths++) {
      const lots = hundredths / 100;
      expect(size({ riskIn: "amount", risk: (lots * 70).toFixed(2), distance: "7" }).lots).toBe(lots);
    }
  });

  it("converts a third currency by the day's rate, or by the one typed", () => {
    const pounds = { instrument: "GBPJPY", currency: "EUR", balance: "10000", risk: "1", distance: "50" };
    // ¥50,000 a lot is €289.28.
    expect(size(pounds)).toMatchObject({ lots: 0.34, conversion: { from: "JPY", to: "EUR", source: "daily" } });
    expect(size({ ...pounds, rate: "0.01" })).toMatchObject({ lots: 0.2, conversion: { rate: 0.01, source: "typed" } });
    // Neither side is the euro in the table.
    expect(size({ ...pounds, currency: "GBP" }).conversion?.rate).toBeCloseTo(0.836 / 172.84, 8);
    // Only a distance: the pair's own price isn't known.
    expect(size({ currency: "EUR" }).conversion).toMatchObject({ source: "daily" });
  });

  it("asks for a rate it doesn't have", () => {
    expect(problem({ instrument: "USDCNH", currency: "EUR" })).toBe("rate");
    expect(problem({ instrument: "GBPJPY", currency: "EUR", daily: null })).toBe("rate");
    expect(size({ instrument: "GBPJPY", currency: "EUR", daily: null, rate: "0.0058" }).conversion?.source).toBe("typed");
  });

  it("sizes gold by ounces and dollars, without pips", () => {
    const gold = { instrument: "XAUUSD", distance: null, entryPrice: "2650.50", stopPrice: "2645.50", balance: "10000", risk: "1" };
    // $5 × 100 oz is $500 a lot.
    expect(size(gold)).toMatchObject({ lots: 0.2, units: 20, pips: null, distance: 5 });
    expect(size({ ...gold, ounces: "10" })).toMatchObject({ lots: 2, units: 20 });
    expect(size({ ...gold, entryPrice: null, stopPrice: null, distance: "5" }).lots).toBe(0.2);
  });

  it("says what the smallest size would risk when even that is too much", () => {
    const sized = size({ balance: "50", risk: "1" });
    expect(sized.lots).toBe(0);
    expect(sized.smallest).toBeCloseTo(20, 6);
  });

  it("takes an amount without a balance", () => {
    expect(size({ riskIn: "amount", risk: "500", balance: null }).lots).toBe(0.25);
  });

  it("names the first thing that's missing or wrong", () => {
    expect(problem({ instrument: "MES" })).toBe("instrument");
    expect(problem({ distance: null })).toBe("stop");
    expect(problem({ distance: null, entryPrice: "1.07" })).toBe("stop");
    expect(problem({ distance: null, entryPrice: "1.07", stopPrice: "1.0700" })).toBe("stop_at_entry");
    expect(problem({ balance: null })).toBe("balance");
    expect(problem({ risk: null })).toBe("risk");
    expect(problem({ risk: "101" })).toBe("too_much");
    expect(problem({ riskIn: "amount", risk: "100001" })).toBe("too_much");
  });
});
