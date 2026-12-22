import { describe, expect, it } from "vitest";
import { toDecimal } from "@/lib/solana/decimal";
import { buildPositions } from "@/lib/positions/engine";
import type { EngineEvent, Position } from "@/lib/positions/types";
import { MINT, SOL, T0, WALLET_ID, buy, sell, settings } from "./helpers/positions";

const run = (events: EngineEvent[], s = settings()) => buildPositions(events, [], s);
const only = (events: EngineEvent[], s = settings()): Position => {
  const { positions } = run(events, s);
  expect(positions).toHaveLength(1);
  return positions[0]!;
};

// 0.02 SOL of fees in total over five fills.
const FEES = { networkBaseFee: 5000n, priorityFee: 995_000n, tip: 1_000_000n, platformFee: 2_000_000n };
const workedExample = (): EngineEvent[] => [
  buy(0, 1_000_000n, 1n * SOL, { fees: FEES }),
  sell(60, 250_000n, SOL / 2n, { fees: FEES }),
  buy(120, 500_000n, 1n * SOL, { fees: FEES }),
  sell(180, 625_000n, 1n * SOL, { fees: FEES }),
  sell(240, 625_000n, (6n * SOL) / 10n, { fees: FEES }),
];

describe("§8 worked example", () => {
  it("matches the basis and realised figures after every step", () => {
    const steps: [basis: bigint, gross: bigint][] = [
      [1_000_000_000n, 0n],
      [750_000_000n, 250_000_000n],
      [1_750_000_000n, 250_000_000n],
      [875_000_000n, 375_000_000n],
      [0n, 100_000_000n],
    ];
    const events = workedExample();
    steps.forEach(([basis, gross], i) => {
      const p = only(events.slice(0, i + 1));
      expect(p.basisRemaining).toBe(basis);
      expect(p.grossPnl).toBe(gross);
    });
  });

  it("produces the exact results", () => {
    const p = only(workedExample());
    expect(p.status).toBe("closed");
    expect(p.solIn).toBe(2n * SOL);
    expect(p.solOut).toBe(2_100_000_000n);
    expect(p.grossPnl).toBe(100_000_000n);
    expect(p.feesTotal).toBe(20_000_000n);
    expect(p.netPnl).toBe(80_000_000n);
    expect(p.roi!.toString()).toBe("0.04");
    expect(p.outcome).toBe("win");
    expect(p.peakCapital).toBe(1_750_000_000n);
    expect(p.avgEntryPrice!.eq(toDecimal(2).div(1_500_000))).toBe(true);
    expect(p.avgExitPrice!.eq(toDecimal("2.1").div(1_500_000))).toBe(true);
    expect(p.buyCount).toBe(2);
    expect(p.sellCount).toBe(3);
    expect(p.qtyBoughtRaw).toBe(1_500_000_000_000n);
    expect(p.qtySoldRaw).toBe(1_500_000_000_000n);
    expect(p.qtyHeldRaw).toBe(0n);
  });

  it("uses SOL in, not peak capital, as the ROI denominator", () => {
    const p = only(workedExample());
    expect(p.roi!.eq(toDecimal(80_000_000n).div(2_000_000_000n))).toBe(true);
    expect(p.roi!.eq(toDecimal(80_000_000n).div(p.peakCapital))).toBe(false);
  });

  it("derives market cap from the token supply", () => {
    const p = only(workedExample());
    // 1B supply × (2 SOL ÷ 1.5M tokens) and × (2.1 SOL ÷ 1.5M tokens).
    expect(p.entryMcSol!.eq(toDecimal(2_000_000_000).div(1_500_000))).toBe(true);
    expect(p.exitMcSol!.toString()).toBe("1400");
    const unknown = only(workedExample(), settings({ tokens: {} }));
    expect(unknown.entryMcSol).toBeNull();
    expect(unknown.tokenAgeAtEntrySeconds).toBeNull();
  });
});

describe("accounting", () => {
  it("single buy and sell", () => {
    const p = only([buy(0, 1_000_000n, SOL), sell(90, 1_000_000n, (3n * SOL) / 2n)]);
    expect(p.positionKey).toBe(`${WALLET_ID}:${MINT}:sig000000`);
    expect(p.status).toBe("closed");
    expect(p.grossPnl).toBe(SOL / 2n);
    expect(p.netPnl).toBe(SOL / 2n);
    expect(p.roi!.toString()).toBe("0.5");
    expect(p.links).toEqual([
      { parsedEventId: expect.any(BigInt), role: "fill" },
      { parsedEventId: expect.any(BigInt), role: "fill" },
    ]);
  });

  it("multiple buys and multiple sells use the running average cost", () => {
    const p = only([
      buy(0, 1_000_000n, SOL),
      buy(10, 500_000n, SOL),
      sell(20, 750_000n, (12n * SOL) / 10n),
      sell(30, 750_000n, (15n * SOL) / 10n),
    ]);
    // Average cost 2 SOL / 1.5M: each half costs 1 SOL.
    expect(p.grossPnl).toBe(700_000_000n);
    expect(p.buyCount).toBe(2);
    expect(p.sellCount).toBe(2);
    expect(p.peakCapital).toBe(2n * SOL);
  });

  it("partial exit then adding keeps the position open", () => {
    const p = only([buy(0, 1_000_000n, SOL), sell(10, 500_000n, SOL), buy(20, 1_000_000n, SOL / 5n)]);
    expect(p.status).toBe("open");
    expect(p.qtyHeldRaw).toBe(1_500_000_000_000n);
    expect(p.basisRemaining).toBe(700_000_000n);
    expect(p.grossPnl).toBe(SOL / 2n);
    expect(p.closedAt).toBeNull();
    expect(p.holdingSeconds).toBeNull();
    expect(p.roi).toBeNull();
    expect(p.outcome).toBeNull();
  });

  it("net P&L subtracts every fee component", () => {
    const p = only([
      buy(0, 1_000_000n, SOL, { fees: { networkBaseFee: 5000n, priorityFee: 100_000n, tip: 1_000_000n, platformFee: 10_000_000n } }),
      sell(10, 1_000_000n, 11n * (SOL / 10n), { fees: { networkBaseFee: 5000n, priorityFee: 50_000n, platformFee: 11_000_000n } }),
    ]);
    expect(p.feeNetwork).toBe(10_000n);
    expect(p.feePriority).toBe(150_000n);
    expect(p.feeTip).toBe(1_000_000n);
    expect(p.feePlatform).toBe(21_000_000n);
    expect(p.feesTotal).toBe(22_160_000n);
    expect(p.grossPnl).toBe(100_000_000n);
    expect(p.netPnl).toBe(77_840_000n);
  });

  it("peak capital is the highest basis, not total SOL in", () => {
    const p = only([buy(0, 1_000_000n, SOL), sell(10, 500_000n, SOL / 2n), buy(20, 100_000n, SOL / 5n)]);
    expect(p.solIn).toBe(1_200_000_000n);
    expect(p.peakCapital).toBe(SOL);
  });

  it("holding duration, venue, rent and token age", () => {
    const p = only([buy(0, 1_000_000n, SOL, { rentPaid: 2_039_280n }), sell(3725, 1_000_000n, SOL, { rentRefunded: 2_039_280n })]);
    expect(p.openedAt).toEqual(T0);
    expect(p.closedAt).toEqual(new Date(T0.getTime() + 3725_000));
    expect(p.holdingSeconds).toBe(3725);
    expect(p.entryVenue).toBe("pump_curve");
    expect(p.rentPaid).toBe(2_039_280n);
    expect(p.rentRefunded).toBe(2_039_280n);
    expect(p.tokenAgeAtEntrySeconds).toBe(3600);
  });

  it("a sale with no known buy opens a zero-cost-basis position", () => {
    const p = only([sell(0, 1_000n, SOL / 10n)]);
    expect(p.status).toBe("closed");
    expect(p.flags).toMatchObject({ zero_cost_basis: true });
    expect(p.grossPnl).toBe(SOL / 10n);
    expect(p.roi).toBeNull();
    expect(p.outcome).toBeNull();
  });

  it("selling more than is known takes the whole basis and is flagged", () => {
    const p = only([buy(0, 1_000n, SOL), sell(10, 1_500n, 2n * SOL)]);
    expect(p.grossPnl).toBe(SOL);
    expect(p.basisRemaining).toBe(0n);
    expect(p.flags).toMatchObject({ oversold: true });
  });
});
