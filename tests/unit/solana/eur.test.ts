import { describe, expect, it } from "vitest";
import { toDecimal } from "@/lib/solana/decimal";
import { amountsEur, positionEur, sumEur, toEur, type EurEvent } from "@/lib/solana/eur";

const SOL = 1_000_000_000n;
const r = (v: string) => toDecimal(v);
const buy = (sol: bigint, fee: bigint, rate: string | null): EurEvent => ({ role: "fill", kind: "BUY", swapSol: -sol, fee, rate: rate === null ? null : r(rate) });
const sell = (sol: bigint, fee: bigint, rate: string | null): EurEvent => ({ role: "fill", kind: "SELL", swapSol: sol, fee, rate: rate === null ? null : r(rate) });

describe("positionEur", () => {
  // Bought 1 SOL at €100/SOL and 1 SOL at €110, sold for 3 SOL at €120; fees 0.01 SOL per fill.
  const events = [buy(SOL, SOL / 100n, "100"), buy(SOL, SOL / 100n, "110"), sell(3n * SOL, SOL / 100n, "120")];
  const p = { solIn: 2n * SOL, solOut: 3n * SOL, feesTotal: (3n * SOL) / 100n, netPnl: SOL - (3n * SOL) / 100n, outcome: "win" };

  it("converts every leg at its own rate", () => {
    const eur = positionEur(p, events);
    expect(eur.solIn!.eq(210)).toBe(true);
    expect(eur.solOut!.eq(360)).toBe(true);
    expect(eur.fees!.eq("3.3")).toBe(true);
    expect(eur.netPnl!.eq("146.7")).toBe(true);
    // Not SOL P&L × one rate: 0.97 SOL × €120 = €116.40.
    expect(eur.netPnl!.eq(toEur(p.netPnl, r("120")))).toBe(false);
  });

  it("counts failed-attempt fees", () => {
    const failed: EurEvent = { role: "failed", kind: "FAILED_SWAP", swapSol: 0n, fee: SOL / 100n, rate: r("100") };
    const eur = positionEur({ ...p, feesTotal: p.feesTotal + SOL / 100n, netPnl: p.netPnl - SOL / 100n }, [...events, failed]);
    expect(eur.fees!.eq("4.3")).toBe(true);
    expect(eur.netPnl!.eq("145.7")).toBe(true);
  });

  it("is null, never partial, when a rate is missing", () => {
    const eur = positionEur(p, [buy(SOL, SOL / 100n, "100"), buy(SOL, SOL / 100n, null), sell(3n * SOL, SOL / 100n, "120")]);
    expect(eur).toMatchObject({ solIn: null, fees: null, netPnl: null });
    expect(eur.solOut!.eq(360)).toBe(true);
  });

  it("has no P&L while open, after a transfer out, or when the lamports don't add up", () => {
    expect(positionEur({ ...p, outcome: null }, events).netPnl).toBeNull();
    expect(positionEur({ ...p, netPnl: p.netPnl - 5n }, events).netPnl).toBeNull();
    expect(positionEur({ ...p, solIn: p.solIn + 1n }, events).solIn).toBeNull();
    expect(positionEur({ ...p, outcome: null }, events).solIn!.eq(210)).toBe(true);
  });

  it("sums, with null meaning unknown", () => {
    expect(sumEur([r("1.5"), r("2")])!.eq("3.5")).toBe(true);
    expect(sumEur([])!.isZero()).toBe(true);
    expect(sumEur([r("1"), null])).toBeNull();
    expect(amountsEur([{ amount: SOL, rate: r("150") }, { amount: 0n, rate: null }])!.eq(150)).toBe(true);
    expect(amountsEur([{ amount: SOL, rate: null }])).toBeNull();
  });
});
