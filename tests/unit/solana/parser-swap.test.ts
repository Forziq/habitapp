import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARSER_VERSION, parseTransaction as parse, walletSolChange } from "@/lib/solana/parser";
import { decodeBase58 } from "@/lib/solana/parser/base58";
import type { TrimmedTx } from "@/lib/solana/types";

const parseTransaction = (tx: TrimmedTx, wallet: string) => parse(tx, wallet).events;

const WALLET = "EjZ6Q8fkrasQ1aAZHiLkPzQqZFD9jNXvHryHRbbEi1YW";
const load = (name: string) => JSON.parse(readFileSync(`tests/fixtures/solana/${name}.json`, "utf8")) as TrimmedTx;

const swaps = {
  buy_curve: { kind: "BUY", venue: "pump_curve", swapSol: -60_000_000n, tip: 1_000_000n, platformFee: 600_000n, priority: 9_999n, rentPaid: 1_513_840n, amount: 256_993_928_265n },
  sell_curve: { kind: "SELL", venue: "pump_curve", swapSol: 71_250_000n, tip: 1_000_000n, platformFee: 712_500n, priority: 9_999n, rentPaid: 0n, amount: 256_993_928_265n },
  buy_pumpswap: { kind: "BUY", venue: "pumpswap", swapSol: -80_000_000n, tip: 1_000_000n, platformFee: 800_000n, priority: 10_000n, rentPaid: 0n, amount: 32_289_992_931n },
  sell_pumpswap: { kind: "SELL", venue: "pumpswap", swapSol: 9_120_000n, tip: 1_000_000n, platformFee: 91_200n, priority: 10_000n, rentPaid: 0n, amount: 3_228_999_293n },
} as const;

describe("parseTransaction: swaps", () => {
  for (const [name, want] of Object.entries(swaps)) {
    it(`${name}: kind, venue and fee decomposition`, () => {
      const events = parseTransaction(load(name), WALLET);
      expect(events).toHaveLength(1);
      const e = events[0]!;
      expect(e).toMatchObject({
        kind: want.kind,
        venue: want.venue,
        swapSol: want.swapSol,
        networkBaseFee: 5000n,
        priorityFee: want.priority,
        tip: want.tip,
        platformFee: want.platformFee,
        rentPaid: want.rentPaid,
        rentRefunded: 0n,
        tokenAmountRaw: want.amount,
        parserVersion: PARSER_VERSION,
      });
      expect(e.mint).toBeTruthy();
    });
  }

  it("reconciles to the exact lamport on every fixture", () => {
    for (const name of Object.keys(swaps)) {
      const tx = load(name);
      const e = parseTransaction(tx, WALLET)[0]!;
      const sum = e.swapSol - e.networkBaseFee - e.priorityFee - e.tip - e.platformFee - e.rentPaid + e.rentRefunded;
      expect(sum, name).toBe(walletSolChange(tx, WALLET));
    }
  });

  it("matches the raw balance change of the wallet account", () => {
    for (const name of Object.keys(swaps)) {
      const tx = load(name);
      const i = tx.accountKeys.findIndex((k) => k.pubkey === WALLET);
      expect(walletSolChange(tx, WALLET), name).toBe(BigInt(tx.postBalances[i]!) - BigInt(tx.preBalances[i]!));
    }
  });

  it("does not produce a BUY or SELL for failed, rent-reclaim and deposit fixtures", () => {
    for (const name of ["failed_swap", "rent_reclaim", "deposit"]) {
      for (const e of parseTransaction(load(name), WALLET)) expect(["BUY", "SELL"], name).not.toContain(e.kind);
    }
  });
});

describe("wSOL and Token-2022 handling", () => {
  const WSOL = "So11111111111111111111111111111111111111112";
  const key = (pubkey: string, signer = false) => ({ pubkey, signer, writable: true });

  // wallet pays a persistent wSOL account 1_000 lamports of wrapped SOL and receives tokens on a Token-2022 account.
  function synthetic(): TrimmedTx {
    return {
      signature: "syn",
      slot: 1,
      blockTime: 1,
      err: null,
      fee: "5000",
      accountKeys: [key("W", true), key("wsolAcct"), key("tokAcct"), key("curve"), key("pump")],
      loadedAddresses: { writable: [], readonly: [] },
      preBalances: ["10000000", "2039280", "2074080", "5", "1"],
      postBalances: ["10000000", "2039280", "2074080", "5", "1"],
      preTokenBalances: [
        { accountIndex: 1, mint: WSOL, owner: "W", programId: "Tokenkeg", amount: "5000000", decimals: 9 },
        { accountIndex: 2, mint: "M", owner: "W", programId: "Tokenz", amount: "0", decimals: 6 },
      ],
      postTokenBalances: [
        { accountIndex: 1, mint: WSOL, owner: "W", programId: "Tokenkeg", amount: "3000000", decimals: 9 },
        { accountIndex: 2, mint: "M", owner: "W", programId: "Tokenz", amount: "777", decimals: 6 },
      ],
      instructions: [{ programIdIndex: 4, accounts: [0, 3, 2], data: "" }],
      innerInstructions: [],
    };
  }

  it("counts a wSOL account spent on a buy as SOL spent", () => {
    const tx = synthetic();
    tx.accountKeys[4] = key("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
    const [e] = parseTransaction(tx, "W");
    expect(e).toMatchObject({ kind: "BUY", swapSol: -2_000_000n + 5000n, networkBaseFee: 5000n, tokenAmountRaw: 777n });
    // native balance is unchanged, so the whole change comes from wSOL and the fee is added back out of the remainder
    expect(walletSolChange(tx, "W")).toBe(-2_000_000n);
  });

  it("does not treat the wrapped amount of a closed wSOL account as rent", () => {
    const tx = synthetic();
    tx.accountKeys[4] = key("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
    // wSOL account (rent 2_039_280 + 5_000_000 wrapped) is closed into the wallet, which then pays 9_000_000 to the curve
    tx.preBalances[1] = "7039280";
    tx.postBalances = ["8039280", "0", "2074080", "5", "1"];
    tx.postTokenBalances = tx.postTokenBalances.filter((b) => b.accountIndex !== 1);
    const [e] = parseTransaction(tx, "W");
    expect(e).toMatchObject({ kind: "BUY", rentRefunded: 2_039_280n, swapSol: -8_995_000n });
    const sum = e!.swapSol - e!.networkBaseFee - e!.priorityFee - e!.tip - e!.platformFee - e!.rentPaid + e!.rentRefunded;
    expect(sum).toBe(walletSolChange(tx, "W"));
  });

  it("does not produce a swap for a multi-mint transaction", () => {
    const tx = synthetic();
    tx.accountKeys[4] = key("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
    tx.postTokenBalances.push({ accountIndex: 3, mint: "N", owner: "W", programId: "Tokenkeg", amount: "5", decimals: 0 });
    expect(parseTransaction(tx, "W").map((e) => e.kind)).toEqual(["UNSUPPORTED"]);
  });
});

describe("decodeBase58", () => {
  it("decodes leading zeros and rejects bad characters", () => {
    expect(Array.from(decodeBase58("11")!)).toEqual([0, 0]);
    expect(Array.from(decodeBase58("3Bxs4h24hBtQy9rw")!).length).toBeGreaterThan(0);
    expect(decodeBase58("0OIl")).toBeNull();
  });
});
