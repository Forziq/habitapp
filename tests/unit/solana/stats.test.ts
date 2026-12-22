import { describe, expect, it } from "vitest";
import { isWalletAddress, shortAddress } from "@/lib/solana/address";
import { solanaGroups, type SolanaStatTrade } from "@/lib/solana/stats";

describe("isWalletAddress", () => {
  it("takes 32 bytes of base58 only", () => {
    expect(isWalletAddress("So11111111111111111111111111111111111111112")).toBe(true);
    expect(isWalletAddress("11111111111111111111111111111111")).toBe(true);
    expect(isWalletAddress("So1111111111111111111111111111111111111111O")).toBe(false); // O isn't in the alphabet
    expect(isWalletAddress("z".repeat(44))).toBe(false); // 33 bytes
    expect(isWalletAddress("4".repeat(87))).toBe(false); // as long as a secret key
  });

  it("shortens a long one", () => {
    expect(shortAddress("So11111111111111111111111111111111111111112")).toBe("So11…1112");
    expect(shortAddress("short")).toBe("short");
  });
});

describe("solanaGroups", () => {
  const trade = (over: Partial<SolanaStatTrade>): SolanaStatTrade => ({ net: 100, r: null, setup: null, entryAt: new Date(0), emotions: [], mood: null, holdSeconds: 30, ageSeconds: 60, venue: "pump_curve", ...over });
  const labels = (groups: { label: string; trades: number }[]) => groups.map(({ label, trades }) => [label, trades]);

  it("puts trades in order of time, edges in the longer group, and leaves open ones out", () => {
    const { byHold, byAge, byVenue } = solanaGroups([
      trade({ holdSeconds: 14_400, ageSeconds: null, venue: "pumpswap" }),
      trade({ holdSeconds: 59 }),
      trade({ holdSeconds: 60 }),
      trade({ net: null }),
    ]);
    expect(labels(byHold)).toEqual([["Under 1 min", 1], ["1–5 min", 1], ["Over 4 h", 1]]);
    expect(labels(byAge)).toEqual([["Under 5 min old", 2], ["Not known", 1]]);
    expect(labels(byVenue)).toEqual([["Bonding curve", 2], ["PumpSwap", 1]]);
  });
});
