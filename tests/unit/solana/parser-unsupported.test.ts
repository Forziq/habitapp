import { describe, expect, it } from "vitest";
import { allocateProRata, largestIndex } from "@/lib/solana/allocate";
import { parseTransaction } from "@/lib/solana/parser";
import type { TrimmedTx } from "@/lib/solana/types";
import { FIXTURE_WALLET as W, PUMP, SYSTEM, loadFixture, parseOk, synthTx, tokenBalance, transferData } from "./helpers/solana";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Wallet swaps 100 of M1 for 50 of M2 (plus optional extra mints) and pays the fee. */
function tokenForToken(withPump: boolean, extraMints: string[] = []): TrimmedTx {
  const accounts: [string, bigint, bigint, boolean?][] = [
    [W, 1_000_000_000n, 999_995_000n, true],
    ["AtaM1", 2_039_280n, 2_039_280n],
    ["AtaM2", 2_039_280n, 2_039_280n],
    [PUMP, 1n, 1n],
    ...extraMints.map((m): [string, bigint, bigint] => [`Ata${m}`, 2_039_280n, 2_039_280n]),
  ];
  return synthTx(accounts, {
    fee: 5000n,
    pre: [tokenBalance(1, "M1", W, 100n), tokenBalance(2, "M2", W, 0n), ...extraMints.map((m, i) => tokenBalance(4 + i, m, W, 0n))],
    post: [tokenBalance(1, "M1", W, 0n), tokenBalance(2, "M2", W, 50n), ...extraMints.map((m, i) => tokenBalance(4 + i, m, W, 7n))],
    instructions: withPump ? [{ programIdIndex: 3, accounts: [0, 1, 2], data: "" }] : [],
  });
}

describe("UNSUPPORTED", () => {
  it("token↔token swap through a Pump program", () => {
    const result = parseTransaction(tokenForToken(true), W);
    expect(result.status).toBe("unsupported");
    expect(result.events).toMatchObject([
      { kind: "UNSUPPORTED", mint: null, venue: "pump_curve", networkBaseFee: 5000n, flags: { reason: "token_to_token", mints: ["M1", "M2"] } },
    ]);
    parseOk(tokenForToken(true));
  });

  it("token↔token swap on an unknown venue", () => {
    expect(parseOk(tokenForToken(false))).toMatchObject([{ kind: "UNSUPPORTED", venue: "unknown", flags: { reason: "token_to_token" } }]);
  });

  it("multi-mint swap", () => {
    expect(parseOk(tokenForToken(true, ["M3"]))).toMatchObject([
      { kind: "UNSUPPORTED", mint: null, flags: { reason: "multi_mint", mints: ["M1", "M2", "M3"] } },
    ]);
  });

  it("PumpSwap pool quoted in something other than SOL", () => {
    const tx = loadFixture("buy_pumpswap");
    const pool = tx.instructions.find((ix) => tx.accountKeys[ix.programIdIndex]?.pubkey === "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA")!;
    tx.accountKeys[pool.accounts[4]!]!.pubkey = USDC;
    const result = parseTransaction(tx, W);
    expect(result.status).toBe("unsupported");
    expect(result.events).toMatchObject([
      { kind: "UNSUPPORTED", venue: "pumpswap", mint: "J9viWukLwYSA46CtfKMKtMbStCETcyiwpgwTDrSytXeU", flags: { reason: "non_sol_quote" } },
    ]);
  });

  it("SOL for token without a Pump program is a trade on an unsupported venue, not a TOKEN_IN", () => {
    const tx = synthTx(
      [[W, 1_000_000_000n, 1_000_000_000n - 5000n - 50_000_000n, true], ["Ata", 2_039_280n, 2_039_280n], ["Pool", 1n, 50_000_001n], [SYSTEM, 1n, 1n]],
      {
        fee: 5000n,
        pre: [tokenBalance(1, "M", W, 0n)],
        post: [tokenBalance(1, "M", W, 777n)],
        instructions: [{ programIdIndex: 3, accounts: [0, 2], data: transferData(50_000_000n) }],
      },
    );
    expect(parseOk(tx)).toMatchObject([{ kind: "UNSUPPORTED", mint: "M", tokenAmountRaw: 777n, flags: { reason: "unknown_venue" } }]);
  });
});

describe("malformed input", () => {
  const cases: [string, unknown][] = [
    ["empty object", {}],
    ["null", null],
    ["a string", "not a transaction"],
    ["non-numeric fee", { ...loadFixture("buy_curve"), fee: "abc" }],
    ["negative balance", { ...loadFixture("deposit"), postBalances: ["-1", "0", "1", "1"] }],
    ["balances shorter than keys", { ...loadFixture("deposit"), preBalances: ["1"] }],
  ];
  for (const [name, input] of cases) {
    it(`${name} → failed with a message`, () => {
      const result = parseTransaction(input, W);
      expect(result.status).toBe("failed");
      expect(result.error).toMatch(/malformed transaction/);
      expect(result.events).toEqual([]);
    });
  }

  it("an error thrown while reading the input is caught", () => {
    const tx = loadFixture("deposit");
    Object.defineProperty(tx, "signature", {
      get() {
        throw new Error("boom");
      },
    });
    expect(parseTransaction(tx, W)).toEqual({ status: "failed", error: "boom", events: [] });
  });

  it("a wallet that is not part of the transaction", () => {
    expect(parseTransaction(loadFixture("deposit"), "SomeoneElse1111111111111111111111111111111")).toMatchObject({
      status: "failed",
      error: "wallet is not part of the transaction",
    });
  });

  it("dangling indexes and bad instruction data do not throw", () => {
    const tx = loadFixture("deposit");
    tx.instructions.push({ programIdIndex: 99, accounts: [500, 7], data: "0OIl" });
    tx.innerInstructions.push({ index: 0, instructions: [{ programIdIndex: 2, accounts: [1], data: "" }] });
    expect(parseOk(tx).map((e) => e.kind)).toEqual(["SOL_IN"]);
  });
});

describe("allocateProRata", () => {
  it("always sums to the total, remainder to the largest weight", () => {
    expect(allocateProRata(10n, [1n, 1n, 1n])).toEqual([4n, 3n, 3n]);
    expect(allocateProRata(10n, [1n, 3n])).toEqual([2n, 8n]);
    expect(allocateProRata(-7n, [1n, 1n])).toEqual([-4n, -3n]);
  });

  it("puts everything on the first entry when no weight is positive", () => {
    expect(allocateProRata(5n, [0n, 0n])).toEqual([5n, 0n]);
    expect(allocateProRata(5n, [])).toEqual([]);
  });

  it("largestIndex prefers the first on ties", () => {
    expect(largestIndex([2n, 5n, 5n])).toBe(1);
    expect(largestIndex([])).toBe(-1);
  });
});
