import { describe, expect, it } from "vitest";
import { findOrphanKeys } from "@/lib/positions/corrections";
import { buildPositions } from "@/lib/positions/engine";
import type { EngineCorrection, EngineEvent } from "@/lib/positions/types";
import { SOL, T0, TOKEN, buy, correction, keyAt, sell, settings, shuffle } from "./helpers/positions";

const run = (events: EngineEvent[], corrections: EngineCorrection[] = []) =>
  buildPositions(events, corrections, settings());

// Two round trips; the first leaves 5k tokens of dust (0.005 SOL of basis) that roll into the second.
const roundTrips = () => [
  buy(0, 1_000_000n, SOL),
  sell(10, 995_000n, (12n * SOL) / 10n),
  buy(100, 1_000_000n, SOL),
  sell(110, 1_005_000n, 2n * SOL),
];

describe("MERGE", () => {
  it("joins two positions under the older key, whichever way round the payload names them", () => {
    const events = roundTrips();
    const { positions: before } = run(events);
    expect(before.map((p) => p.positionKey)).toEqual([keyAt(0), keyAt(100)]);

    const merge = correction("MERGE", { keep: keyAt(100), absorb: keyAt(0) });
    const { positions, skippedCorrections } = run(events, [merge]);
    expect(skippedCorrections).toEqual([]);
    expect(positions).toHaveLength(1);
    const p = positions[0]!;
    expect(p.positionKey).toBe(keyAt(0));
    expect(p.status).toBe("closed");
    expect([p.buyCount, p.sellCount]).toEqual([2, 2]);
    expect(p.solIn).toBe(2n * SOL);
    expect(p.qtyHeldRaw).toBe(0n);
    // The first close's dust write-off is undone: 3.2 out − 2.0 in.
    expect(p.grossPnl).toBe(1_200_000_000n);
    expect(p.flags).toMatchObject({ merged: [keyAt(100)] });
    expect(p.flags.dust_written_off).toBeUndefined();
    expect(p.closedAt).toEqual(new Date(T0.getTime() + 110_000));
  });

  it("keeps later positions pointing at the kept key", () => {
    const events = [...roundTrips(), buy(200, 1_000n, SOL / 100n)];
    const { positions } = run(events, [correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) })]);
    expect(positions.map((p) => [p.positionKey, p.reentryOf])).toEqual([
      [keyAt(0), null],
      [keyAt(200), keyAt(0)],
    ]);
  });

  it("follows a chain of merges made in creation order", () => {
    const events = [...roundTrips(), buy(200, 1_000_000n, SOL), sell(210, 1_000_000n, SOL)];
    const first = correction("MERGE", { keep: keyAt(100), absorb: keyAt(200) }, 1);
    const second = correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) }, 2);
    const { positions, skippedCorrections } = run(events, [second, first]);
    expect(skippedCorrections).toEqual([]);
    expect(positions.map((p) => p.positionKey)).toEqual([keyAt(0)]);
    expect(positions[0]!.buyCount).toBe(3);
  });

  it("is skipped when the positions are not consecutive or a key is unknown", () => {
    const events = [...roundTrips(), buy(200, 1_000_000n, SOL), sell(210, 1_000_000n, SOL)];
    const gap = correction("MERGE", { keep: keyAt(0), absorb: keyAt(200) });
    const unknown = correction("MERGE", { keep: keyAt(0), absorb: "nope" });
    const { positions, skippedCorrections } = run(events, [gap, unknown]);
    expect(positions).toHaveLength(3);
    expect(skippedCorrections).toEqual([gap.id, unknown.id]);
  });
});

describe("SPLIT_AT", () => {
  // 10% is left after the first sale, above both dust thresholds, so the engine sees one long position.
  const events = () => [
    buy(0, 1_000_000n, SOL),
    sell(10, 900_000n, (18n * SOL) / 10n),
    buy(100, 1_000_000n, SOL),
    sell(110, 1_100_000n, 2n * SOL),
  ];

  it("starts a new position keyed by the split signature", () => {
    expect(run(events()).positions).toHaveLength(1);
    const split = correction("SPLIT_AT", { positionKey: keyAt(0), signature: "sig000100" });
    const { positions, skippedCorrections } = run(events(), [split]);
    expect(skippedCorrections).toEqual([]);
    const [a, b] = positions;
    expect(a!.positionKey).toBe(keyAt(0));
    expect(a!.status).toBe("closed");
    // The 100k tokens left behave like dust: their 0.1 SOL of basis is written off and they move on at zero cost.
    expect(a!.grossPnl).toBe(800_000_000n);
    expect(a!.flags).toMatchObject({ dust_written_off: "100000000" });
    expect(b!.positionKey).toBe(keyAt(100));
    expect(b!.reentryOf).toBe(keyAt(0));
    expect(b!.flags).toMatchObject({ split_from: keyAt(0), dust_carried_in: (100_000n * TOKEN).toString() });
    expect(b!.grossPnl).toBe(SOL);
    expect(a!.grossPnl + b!.grossPnl).toBe(run(events()).positions[0]!.grossPnl);
  });

  it("is undone by a later MERGE of the two halves", () => {
    const split = correction("SPLIT_AT", { positionKey: keyAt(0), signature: "sig000100" }, 1);
    const merge = correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) }, 2);
    const merged = run(events(), [split, merge]).positions;
    const plain = run(events()).positions;
    expect(merged).toHaveLength(1);
    expect(merged[0]!.positionKey).toBe(plain[0]!.positionKey);
    expect(merged[0]!.grossPnl).toBe(plain[0]!.grossPnl);
    expect(merged[0]!.basisRemaining).toBe(plain[0]!.basisRemaining);
  });

  it("is skipped when the signature is not in that position", () => {
    const split = correction("SPLIT_AT", { positionKey: keyAt(0), signature: "sig999999" });
    expect(run(events(), [split]).skippedCorrections).toEqual([split.id]);
  });
});

describe("EXCLUDE_EVENT", () => {
  it("drops the event before replay (id as a string or a number)", () => {
    const dup = buy(5, 1_000_000n, SOL);
    const events = [buy(0, 1_000_000n, SOL), dup, sell(10, 1_000_000n, 2n * SOL)];
    for (const parsedEventId of [dup.id.toString(), Number(dup.id)]) {
      const { positions, skippedCorrections } = run(events, [correction("EXCLUDE_EVENT", { parsedEventId })]);
      expect(skippedCorrections).toEqual([]);
      expect(positions[0]!.solIn).toBe(SOL);
      expect(positions[0]!.status).toBe("closed");
      expect(positions[0]!.links.map((l) => l.parsedEventId)).not.toContain(dup.id);
    }
  });

  it("changes the key when the opening event is excluded", () => {
    const first = buy(0, 1_000n, SOL / 10n);
    const { positions } = run([first, buy(5, 1_000n, SOL / 10n)], [
      correction("EXCLUDE_EVENT", { parsedEventId: first.id.toString() }),
    ]);
    expect(positions.map((p) => p.positionKey)).toEqual([keyAt(5)]);
  });
});

describe("WRITE_OFF", () => {
  const at = new Date(T0.getTime() + 3600_000);

  it("realises the remaining basis as a loss and closes the position as written_off", () => {
    const events = [buy(0, 1_000_000n, SOL), sell(10, 500_000n, SOL / 5n)];
    const { positions, skippedCorrections } = run(events, [
      correction("WRITE_OFF", { positionKey: keyAt(0), at: at.toISOString() }),
    ]);
    expect(skippedCorrections).toEqual([]);
    const p = positions[0]!;
    expect(p.status).toBe("written_off");
    expect(p.closedAt).toEqual(at);
    expect(p.basisRemaining).toBe(0n);
    expect(p.grossPnl).toBe(-800_000_000n);
    expect(p.outcome).toBe("loss");
    expect(p.flags).toMatchObject({ written_off_basis: "500000000" });
  });

  it("applies at `at`: later sales of the written-off tokens still belong to it", () => {
    const events = [buy(0, 1_000_000n, SOL), sell(10, 500_000n, SOL / 5n), sell(7200, 500_000n, SOL / 100n)];
    const { positions } = run(events, [correction("WRITE_OFF", { positionKey: keyAt(0), at })]);
    expect(positions).toHaveLength(1);
    expect(positions[0]!.status).toBe("written_off");
    expect(positions[0]!.grossPnl).toBe(-790_000_000n);
    expect(positions[0]!.flags).toMatchObject({ sold_after_close: true });
  });

  it("is skipped for a position that closed on its own, or with an invalid date", () => {
    const events = [buy(0, 1_000_000n, SOL), sell(10, 1_000_000n, SOL)];
    const closed = correction("WRITE_OFF", { positionKey: keyAt(0), at });
    const invalid = correction("WRITE_OFF", { positionKey: keyAt(0), at: "not a date" });
    const { positions, skippedCorrections } = run(events, [closed, invalid]);
    expect(positions[0]!.status).toBe("closed");
    expect(skippedCorrections).toEqual([closed.id, invalid.id]);
  });
});

describe("VOID", () => {
  it("drops the position and its links but leaves its neighbours as they were", () => {
    const events = roundTrips();
    const plain = run(events).positions;
    const voided = correction("VOID", { positionKey: keyAt(0) });
    const { positions, skippedCorrections } = run(events, [voided]);
    expect(skippedCorrections).toEqual([]);
    expect(positions.map((p) => p.positionKey)).toEqual([keyAt(100)]);
    // The second position still gets the first one's dust, exactly as without the void.
    expect(positions[0]).toEqual(plain[1]);
  });

  it("follows a merge to the kept key, and is skipped for an unknown key", () => {
    const merge = correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) }, 1);
    const absorbed = correction("VOID", { positionKey: keyAt(100) }, 2);
    expect(run(roundTrips(), [merge, absorbed]).positions).toEqual([]);
    const unknown = correction("VOID", { positionKey: "nope" });
    expect(run(roundTrips(), [unknown]).skippedCorrections).toEqual([unknown.id]);
  });
});

describe("replay", () => {
  it("is deterministic with corrections, whatever the input order", () => {
    const events = [...roundTrips(), buy(200, 1_000_000n, SOL), sell(210, 400_000n, SOL)];
    const corrections = [
      correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) }, 1),
      correction("WRITE_OFF", { positionKey: keyAt(200), at: new Date(T0.getTime() + 300_000) }, 2),
    ];
    const expected = run(events, corrections);
    for (const seed of [1, 2, 3]) {
      expect(buildPositions(shuffle(events, seed), shuffle(corrections, seed), settings())).toEqual(expected);
    }
  });
});

describe("findOrphanKeys", () => {
  it("lists reflections whose position key disappeared after a rebuild", () => {
    const { positions } = run(roundTrips(), [correction("MERGE", { keep: keyAt(0), absorb: keyAt(100) })]);
    const live = positions.map((p) => p.positionKey);
    expect(findOrphanKeys([keyAt(100), keyAt(0), keyAt(100)], live)).toEqual([keyAt(100)]);
  });
});
