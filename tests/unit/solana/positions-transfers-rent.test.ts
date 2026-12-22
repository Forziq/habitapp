import { describe, expect, it } from "vitest";
import { buildPositions } from "@/lib/positions/engine";
import type { EngineCorrection, EngineEvent, Position } from "@/lib/positions/types";
import { SOL, T0, TOKEN, buy, correction, keyAt, reclaim, sell, settings, tokenIn, tokenOut } from "./helpers/positions";

const run = (events: EngineEvent[], corrections: EngineCorrection[] = []) =>
  buildPositions(events, corrections, settings());
const roleOf = (p: Position, e: EngineEvent) => p.links.find((l) => l.parsedEventId === e.id)?.role;

const RENT = 2_039_280n;

describe("transfers", () => {
  it("a transfer out of everything closes the position as transferred, with no P&L", () => {
    const out = tokenOut(10, 1_000_000n, { fees: { networkBaseFee: 5000n } });
    const [p] = run([buy(0, 1_000_000n, SOL), out]).positions;
    expect(p!.status).toBe("transferred");
    expect(p!.closedAt).toEqual(new Date(T0.getTime() + 10_000));
    expect(p!.basisRemaining).toBe(0n);
    expect(p!.grossPnl).toBe(0n);
    expect(p!.feeNetwork).toBe(5000n);
    expect(p!.roi).toBeNull();
    expect(p!.outcome).toBeNull();
    expect(p!.flags).toMatchObject({ transferred: (1_000_000n * TOKEN).toString(), transferred_basis: "1000000000" });
    expect(roleOf(p!, out)).toBe("fill");
  });

  it("a partial transfer out removes tokens at average cost", () => {
    const [p] = run([buy(0, 1_000_000n, SOL), tokenOut(10, 400_000n), sell(20, 600_000n, (9n * SOL) / 10n)]).positions;
    expect(p!.status).toBe("closed");
    // 0.6 SOL of basis is left for the 600k sold at 0.9.
    expect(p!.grossPnl).toBe(300_000_000n);
    expect(p!.flags).toMatchObject({ transferred_basis: "400000000" });
  });

  it("a transfer in to an open position adds zero-cost tokens and flags their sale", () => {
    const [p] = run([buy(0, 1_000_000n, SOL), tokenIn(10, 1_000_000n), sell(20, 2_000_000n, 3n * SOL)]).positions;
    expect(p!.status).toBe("closed");
    expect(p!.qtyBoughtRaw).toBe(1_000_000n * TOKEN);
    expect(p!.grossPnl).toBe(2n * SOL);
    expect(p!.flags).toMatchObject({ zero_cost_in: (1_000_000n * TOKEN).toString(), zero_cost_sale: true });
  });

  it("selling tokens received with no position open creates a zero_cost_basis position", () => {
    const received = tokenIn(0, 1_000_000n);
    const { positions } = run([received, sell(10, 1_000_000n, SOL / 2n)]);
    expect(positions).toHaveLength(1);
    const p = positions[0]!;
    expect(p.positionKey).toBe(keyAt(10));
    expect(p.status).toBe("closed");
    expect(p.grossPnl).toBe(SOL / 2n);
    expect(p.flags).toMatchObject({ zero_cost_basis: true, zero_cost_in: (1_000_000n * TOKEN).toString(), zero_cost_sale: true });
    expect(p.flags.oversold).toBeUndefined();
    expect(roleOf(p, received)).toBe("fill");
  });

  it("tokens received before a buy join it at zero cost", () => {
    const [p] = run([tokenIn(0, 500_000n), buy(10, 500_000n, SOL), sell(20, 1_000_000n, SOL)]).positions;
    expect(p!.qtyBoughtRaw).toBe(500_000n * TOKEN);
    expect(p!.grossPnl).toBe(0n);
    expect(p!.flags).toMatchObject({ zero_cost_in: (500_000n * TOKEN).toString(), zero_cost_sale: true });
  });
});

describe("automatic rent linking", () => {
  it("re-entries sharing one token account: the late reclaim goes to the most recent position", () => {
    const refund = reclaim(200, RENT);
    const { positions, unlinkedRent } = run([
      buy(0, 1_000_000n, SOL, { rentPaid: RENT }),
      sell(10, 1_000_000n, SOL),
      buy(100, 1_000_000n, SOL),
      sell(110, 1_000_000n, SOL),
      refund,
    ]);
    const [a, b] = positions;
    expect([a!.rentPaid, a!.rentRefunded]).toEqual([RENT, 0n]);
    expect([b!.rentPaid, b!.rentRefunded]).toEqual([0n, RENT]);
    expect(roleOf(b!, refund)).toBe("rent_refund");
    expect(roleOf(a!, refund)).toBeUndefined();
    expect(unlinkedRent).toEqual([]);
  });

  it("a reclaim between positions goes to the earlier one; the recreated account's rent to the later", () => {
    const refund = reclaim(50, RENT);
    const [a, b] = run([
      buy(0, 1_000_000n, SOL, { rentPaid: RENT }),
      sell(10, 1_000_000n, SOL),
      refund,
      buy(100, 1_000_000n, SOL, { rentPaid: RENT }),
      sell(110, 1_000_000n, SOL, { rentRefunded: RENT }),
    ]).positions;
    expect([a!.rentPaid, a!.rentRefunded]).toEqual([RENT, RENT]);
    expect([b!.rentPaid, b!.rentRefunded]).toEqual([RENT, RENT]);
    expect(roleOf(a!, refund)).toBe("rent_refund");
  });

  it("prefers the position that used the closed account", () => {
    const [a, b] = run([
      buy(0, 1_000_000n, SOL, { account: "acc1" }),
      sell(10, 1_000_000n, SOL, { account: "acc1" }),
      buy(50, 1_000_000n, SOL, { account: "acc2" }),
      reclaim(100, RENT, { account: "acc1" }),
    ]).positions;
    expect(a!.rentRefunded).toBe(RENT);
    expect(b!.rentRefunded).toBe(0n);
  });

  it("rent never changes P&L", () => {
    const plain = run([buy(0, 1_000_000n, SOL), sell(10, 1_000_000n, 2n * SOL)]).positions[0]!;
    const withRent = run([buy(0, 1_000_000n, SOL, { rentPaid: RENT }), sell(10, 1_000_000n, 2n * SOL), reclaim(20, RENT)])
      .positions[0]!;
    expect(withRent.netPnl).toBe(plain.netPnl);
    expect(withRent.outcome).toBe(plain.outcome);
  });

  it("a refund with no resolvable mint or position goes to Unlinked SOL", () => {
    const noMint = reclaim(10, RENT, { mint: null });
    const noPosition = reclaim(20, RENT, { mint: "Unknown" });
    const { unlinkedRent } = run([buy(0, 1_000n, SOL / 100n), noMint, noPosition]);
    expect(unlinkedRent.map((u) => [u.parsedEventId, u.rentRefunded, u.reason])).toEqual([
      [noMint.id, RENT, "no_position"],
      [noPosition.id, RENT, "no_position"],
    ]);
  });
});

describe("RENT_LINK and RENT_UNLINK", () => {
  const events = () => {
    const refund = reclaim(200, RENT);
    return {
      refund,
      list: [
        buy(0, 1_000_000n, SOL, { rentPaid: RENT }),
        sell(10, 1_000_000n, SOL),
        buy(100, 1_000_000n, SOL),
        sell(110, 1_000_000n, SOL),
        refund,
      ],
    };
  };

  it("RENT_LINK relinks a refund to another position", () => {
    const { refund, list } = events();
    const link = correction("RENT_LINK", { parsedEventId: refund.id.toString(), positionKey: keyAt(0) });
    const { positions, skippedCorrections } = run(list, [link]);
    const [a, b] = positions;
    expect(a!.rentRefunded).toBe(RENT);
    expect(b!.rentRefunded).toBe(0n);
    expect(roleOf(a!, refund)).toBe("rent_refund");
    expect(skippedCorrections).toEqual([]);
  });

  it("RENT_LINK can link a refund with no mint", () => {
    const orphan = reclaim(300, RENT, { mint: null });
    const { positions, unlinkedRent } = run(
      [...events().list, orphan],
      [correction("RENT_LINK", { parsedEventId: orphan.id.toString(), positionKey: keyAt(100) })],
    );
    expect(positions[1]!.rentRefunded).toBe(2n * RENT);
    expect(unlinkedRent).toEqual([]);
  });

  it("RENT_LINK to an unknown key is skipped and the automatic link stays", () => {
    const { refund, list } = events();
    const link = correction("RENT_LINK", { parsedEventId: refund.id.toString(), positionKey: "gone" });
    const { positions, skippedCorrections } = run(list, [link]);
    expect(positions[1]!.rentRefunded).toBe(RENT);
    expect(skippedCorrections).toEqual([link.id]);
  });

  it("RENT_UNLINK sends a fill's rent to Unlinked SOL but keeps the fill", () => {
    const opening = buy(0, 1_000_000n, SOL, { rentPaid: RENT });
    const { positions, unlinkedRent } = run(
      [opening, sell(10, 1_000_000n, 2n * SOL)],
      [correction("RENT_UNLINK", { parsedEventId: opening.id.toString() })],
    );
    expect(positions[0]!.rentPaid).toBe(0n);
    expect(roleOf(positions[0]!, opening)).toBe("fill");
    expect(unlinkedRent).toEqual([
      { parsedEventId: opening.id, mint: opening.mint, blockTime: opening.blockTime, rentPaid: RENT, rentRefunded: 0n, reason: "unlinked" },
    ]);
  });

  it("the later of two conflicting rent corrections wins", () => {
    const { refund, list } = events();
    const id = refund.id.toString();
    const unlink = correction("RENT_UNLINK", { parsedEventId: id }, 1);
    const relink = correction("RENT_LINK", { parsedEventId: id, positionKey: keyAt(0) }, 2);
    const { positions, unlinkedRent, skippedCorrections } = run(list, [relink, unlink]);
    expect(positions[0]!.rentRefunded).toBe(RENT);
    expect(unlinkedRent).toEqual([]);
    expect(skippedCorrections).toEqual([unlink.id]);
  });
});
