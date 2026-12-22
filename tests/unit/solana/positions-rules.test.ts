import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { buildPositions } from "@/lib/positions/engine";
import { outcomeFor } from "@/lib/positions/metrics";
import type { EngineEvent } from "@/lib/positions/types";
import { MINT, SOL, TOKEN, WALLET_ID, buy, failed, sell, settings, shuffle } from "./helpers/positions";

const run = (events: EngineEvent[], s = settings()) => buildPositions(events, [], s);

describe("dust rule", () => {
  it("closes at ≤ 1% of peak quantity and writes the dust basis off", () => {
    const [p] = run([buy(0, 1_000_000n, SOL), sell(10, 995_000n, (12n * SOL) / 10n)]).positions;
    expect(p!.status).toBe("closed");
    expect(p!.qtyHeldRaw).toBe(5_000n * TOKEN);
    expect(p!.basisRemaining).toBe(0n);
    // 1.2 in − 0.995 cost − 0.005 written off.
    expect(p!.grossPnl).toBe(200_000_000n);
    expect(p!.flags).toMatchObject({ dust_written_off: "5000000" });
  });

  it("closes when the rest is worth less than 0.001 SOL at the last fill price", () => {
    // 10% left, but the last fill prices it at 100k × (0.0009 SOL ÷ 900k) = 0.0001 SOL.
    const [p] = run([buy(0, 1_000_000n, SOL), sell(10, 900_000n, 900_000n)]).positions;
    expect(p!.status).toBe("closed");
    expect(p!.grossPnl).toBe(900_000n - SOL);
  });

  it("stays open above both thresholds", () => {
    const [p] = run([buy(0, 1_000_000n, SOL), sell(10, 980_000n, SOL)]).positions;
    expect(p!.status).toBe("open");
    expect(p!.qtyHeldRaw).toBe(20_000n * TOKEN);
  });

  it("respects custom dust settings", () => {
    const events = [buy(0, 1_000_000n, SOL), sell(10, 950_000n, SOL)];
    expect(run(events).positions[0]!.status).toBe("open");
    expect(run(events, settings({ dustPct: new Decimal(5) })).positions[0]!.status).toBe("closed");
  });

  it("a later sale of the dust goes to the position that bought it", () => {
    const { positions } = run([buy(0, 1_000_000n, SOL), sell(10, 995_000n, SOL), sell(20, 5_000n, 4_000_000n)]);
    expect(positions).toHaveLength(1);
    const p = positions[0]!;
    expect(p.qtyHeldRaw).toBe(0n);
    expect(p.sellCount).toBe(2);
    expect(p.solOut).toBe(SOL + 4_000_000n);
    expect(p.grossPnl).toBe(SOL - 995_000_000n - 5_000_000n + 4_000_000n);
    expect(p.flags).toMatchObject({ sold_after_close: true });
  });
});

describe("re-entry", () => {
  it("a buy after a close opens a new position linked to the previous one", () => {
    const { positions } = run([
      buy(0, 1_000n, SOL, { sig: "aaa" }),
      sell(10, 1_000n, SOL, { sig: "bbb" }),
      buy(20, 2_000n, SOL, { sig: "ccc" }),
    ]);
    expect(positions.map((p) => p.positionKey)).toEqual([`${WALLET_ID}:${MINT}:aaa`, `${WALLET_ID}:${MINT}:ccc`]);
    expect(positions[0]!.reentryOf).toBeNull();
    expect(positions[1]!.reentryOf).toBe(`${WALLET_ID}:${MINT}:aaa`);
    expect(positions[1]!.status).toBe("open");
    expect(positions[1]!.solIn).toBe(SOL);
  });

  it("dust left from the previous position is carried in at zero cost", () => {
    const { positions } = run([buy(0, 1_000_000n, SOL), sell(10, 995_000n, SOL), buy(20, 1_000_000n, SOL)]);
    expect(positions[0]!.qtyHeldRaw).toBe(0n);
    expect(positions[1]!.qtyHeldRaw).toBe(1_005_000n * TOKEN);
    expect(positions[1]!.qtyBoughtRaw).toBe(1_000_000n * TOKEN);
    expect(positions[1]!.basisRemaining).toBe(SOL);
    expect(positions[1]!.flags).toMatchObject({ dust_carried_in: (5_000n * TOKEN).toString() });
  });

  it("positions of different mints never share a key", () => {
    const { positions } = run([buy(0, 1n, SOL, { sig: "x" }), buy(0, 1n, SOL, { sig: "x", mint: "MintB", index: 1 })]);
    expect(new Set(positions.map((p) => p.positionKey)).size).toBe(2);
  });
});

describe("failed attempts", () => {
  it("attach to the open position, or to one opened within 10 minutes", () => {
    const { positions, orphanFees } = run([
      failed(0, 5000n),
      buy(600, 1_000n, SOL),
      failed(700, 7000n),
      sell(800, 1_000n, SOL),
    ]);
    expect(orphanFees).toEqual([]);
    const p = positions[0]!;
    expect(p.failedCount).toBe(2);
    expect(p.feeFailed).toBe(12_000n);
    expect(p.feesTotal).toBe(12_000n);
    expect(p.netPnl).toBe(-12_000n);
    expect(p.links.filter((l) => l.role === "failed")).toHaveLength(2);
  });

  it("are orphaned when too early, after the close, or without a mint", () => {
    const early = failed(0);
    const noMint = failed(5, 5000n, null);
    const late = failed(1000);
    const { positions, orphanFees } = run([early, noMint, buy(601, 1_000n, SOL), sell(700, 1_000n, SOL), late]);
    expect(positions[0]!.failedCount).toBe(0);
    expect(orphanFees.map((o) => o.parsedEventId)).toEqual([early.id, noMint.id, late.id]);
    expect(orphanFees[1]).toMatchObject({ mint: null, fee: 5000n });
  });

  it("a failed attempt after a close attaches to a re-entry within 10 minutes", () => {
    const f = failed(20);
    const { positions, orphanFees } = run([buy(0, 1_000n, SOL), sell(10, 1_000n, SOL), f, buy(300, 1_000n, SOL)]);
    expect(orphanFees).toEqual([]);
    expect(positions[0]!.failedCount).toBe(0);
    expect(positions[1]!.links).toContainEqual({ parsedEventId: f.id, role: "failed" });
  });
});

describe("outcome", () => {
  const pct = (n: number) => new Decimal(n);

  it("uses the breakeven band", () => {
    expect(outcomeFor(new Decimal("0.005"), pct(1))).toBe("breakeven");
    expect(outcomeFor(new Decimal("0.01"), pct(1))).toBe("breakeven");
    expect(outcomeFor(new Decimal("-0.01"), pct(1))).toBe("breakeven");
    expect(outcomeFor(new Decimal("0.0101"), pct(1))).toBe("win");
    expect(outcomeFor(new Decimal("-0.0101"), pct(1))).toBe("loss");
    expect(outcomeFor(new Decimal("0.03"), pct(5))).toBe("breakeven");
    expect(outcomeFor(null, pct(1))).toBeNull();
  });

  it("classifies closed positions by net ROI", () => {
    const close = (out: bigint) => run([buy(0, 1_000n, SOL), sell(10, 1_000n, out)]).positions[0]!.outcome;
    expect(close(1_005_000_000n)).toBe("breakeven");
    expect(close(1_015_000_000n)).toBe("win");
    expect(close(985_000_000n)).toBe("loss");
  });
});

describe("determinism", () => {
  it("shuffled input gives identical output", () => {
    const events = [
      failed(0),
      buy(10, 1_000_000n, SOL, { fees: { priorityFee: 1234n } }),
      buy(10, 50_000n, SOL / 3n, { mint: "MintB", index: 1 }),
      sell(20, 333_333n, SOL / 3n),
      buy(30, 777n, 12_345n),
      failed(35, 5000n, null),
      sell(40, 25_000n, SOL / 7n, { mint: "MintB" }),
      sell(50, 666_000n, SOL),
      failed(60, 5000n, "MintB"),
      sell(70, 25_000n, SOL / 9n, { mint: "MintB" }),
      buy(80, 10n, 1_000n),
    ];
    const expected = run(events);
    expect(expected.positions.length).toBeGreaterThan(2);
    for (const seed of [1, 2, 3, 42, 1337]) {
      expect(run(shuffle(events, seed))).toEqual(expected);
    }
  });
});
