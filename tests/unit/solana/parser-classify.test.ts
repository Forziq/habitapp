import { describe, expect, it } from "vitest";
import { swapInstructions } from "@/lib/solana/parser/failed";
import { FIXTURE_WALLET as W, SYSTEM, loadFixture, parseOk, synthTx, tokenBalance, transferData } from "./helpers/solana";

const WSOL = "So11111111111111111111111111111111111111112";
const JITO_TIP = "DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh";

describe("FAILED_SWAP", () => {
  it("failed Axiom router buy: network fee only, mint unknown", () => {
    const events = parseOk(loadFixture("failed_swap"));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "FAILED_SWAP",
      mint: null,
      venue: "pump_curve",
      networkBaseFee: 5000n,
      priorityFee: 9_999n,
      tip: 0n,
      platformFee: 0n,
      swapSol: 0n,
    });
  });

  it("reads the mint from the swap instruction layout when the pump instruction is present", () => {
    const tx = loadFixture("buy_curve");
    const w = tx.accountKeys.findIndex((k) => k.pubkey === W);
    tx.err = { InstructionError: [3, { Custom: 6002 }] };
    tx.postBalances = tx.preBalances.map((b, i) => (i === w ? String(BigInt(b) - BigInt(tx.fee)) : b));
    tx.postTokenBalances = tx.preTokenBalances;
    const [e] = parseOk(tx);
    expect(e).toMatchObject({ kind: "FAILED_SWAP", mint: "6yy3nTp24B4DJB6p7u3Mc8PWP77YkJ7eoMCMHzAU8d3H", venue: "pump_curve" });
    expect(e!.networkBaseFee + e!.priorityFee).toBe(BigInt(tx.fee));
  });

  it("the layouts name the traded mint on every swap fixture", () => {
    for (const name of ["buy_curve", "sell_curve", "buy_pumpswap", "sell_pumpswap"]) {
      const tx = loadFixture(name);
      const [event] = parseOk(tx);
      const decoded = swapInstructions(tx);
      expect(decoded.length, name).toBeGreaterThan(0);
      for (const s of decoded) {
        expect(s.mint, name).toBe(event!.mint);
        if (s.venue === "pumpswap") expect(s.quoteMint, name).toBe(WSOL);
      }
    }
  });

  it("a failed transaction without a swap program is OTHER", () => {
    const tx = synthTx([[W, 1_000_000n, 995_000n, true], [SYSTEM, 1n, 1n]], { fee: 5000n, err: { InstructionError: [0, "x"] } });
    expect(parseOk(tx)).toMatchObject([{ kind: "OTHER", networkBaseFee: 5000n, swapSol: 0n }]);
  });
});

describe("RENT_RECLAIM", () => {
  it("Axiom reclaim fixture: refund with the reclaim fee as platform fee", () => {
    const events = parseOk(loadFixture("rent_reclaim"));
    expect(events).toEqual([
      expect.objectContaining({
        kind: "RENT_RECLAIM",
        mint: "4N7SEQEsNWCA94MYASoeXs6BfuBtawkDEYqihH5w5Spn",
        tokenAccount: "B5gJ8YNk9tVtcVSkRsoQLEoFUSJnkS8pKn3kkzeE7geb",
        rentRefunded: 1_513_840n,
        platformFee: 20_000n,
        networkBaseFee: 0n,
        swapSol: 0n,
      }),
    ]);
  });

  it("bulk reclaim: one event per account, fees shared by refund size", () => {
    const tx = synthTx(
      [
        [W, 1_000_000_000n, 1_000_000_000n - 5000n - 30_000n + 5_592_400n, true],
        ["Acct1", 2_039_280n, 0n],
        ["Acct2", 2_039_280n, 0n],
        ["Acct3", 1_513_840n, 0n],
        ["AxiomFee", 1_000_000n, 1_030_000n],
        [SYSTEM, 1n, 1n],
      ],
      {
        fee: 5000n,
        pre: [tokenBalance(1, "M1", W, 0n), tokenBalance(2, "M2", W, 0n), tokenBalance(3, "M3", W, 0n)],
        instructions: [{ programIdIndex: 5, accounts: [0, 4], data: transferData(30_000n) }],
      },
    );
    const events = parseOk(tx);
    expect(events.map((e) => [e.kind, e.mint, e.tokenAccount, e.rentRefunded])).toEqual([
      ["RENT_RECLAIM", "M1", "Acct1", 2_039_280n],
      ["RENT_RECLAIM", "M2", "Acct2", 2_039_280n],
      ["RENT_RECLAIM", "M3", "Acct3", 1_513_840n],
    ]);
    expect(events.map((e) => e.platformFee)).toEqual([10_941n, 10_939n, 8_120n]);
    expect(events.map((e) => e.networkBaseFee)).toEqual([1_824n, 1_823n, 1_353n]);
    expect(events.every((e) => e.swapSol === 0n)).toBe(true);
  });
});

describe("TOKEN_IN / TOKEN_OUT", () => {
  it("token sent to another wallet", () => {
    const tx = synthTx(
      [[W, 1_000_000_000n, 999_995_000n, true], ["WalletAta", 2_039_280n, 2_039_280n], ["OtherAta", 2_039_280n, 2_039_280n]],
      {
        fee: 5000n,
        pre: [tokenBalance(1, "M", W, 5000n), tokenBalance(2, "M", "Other", 0n)],
        post: [tokenBalance(1, "M", W, 4000n), tokenBalance(2, "M", "Other", 1000n)],
      },
    );
    expect(parseOk(tx)).toMatchObject([
      { kind: "TOKEN_OUT", mint: "M", tokenAccount: "WalletAta", tokenAmountRaw: 1000n, networkBaseFee: 5000n, swapSol: 0n },
    ]);
  });

  it("token received, with the sender opening the wallet's account", () => {
    const tx = synthTx(
      [["Sender", 5_000_000_000n, 5_000_000_000n - 5000n - 2_039_280n, true], [W, 100_000_000n, 100_000_000n], ["WalletAta", 0n, 2_039_280n], ["SenderAta", 2_039_280n, 2_039_280n]],
      {
        fee: 5000n,
        pre: [tokenBalance(3, "M", "Sender", 1000n)],
        post: [tokenBalance(2, "M", W, 1000n), tokenBalance(3, "M", "Sender", 0n)],
      },
    );
    expect(parseOk(tx)).toMatchObject([{ kind: "TOKEN_IN", mint: "M", tokenAmountRaw: 1000n, networkBaseFee: 0n, rentPaid: 2_039_280n }]);
  });
});

describe("SOL_IN / SOL_OUT", () => {
  it("deposit fixture records the sender", () => {
    expect(parseOk(loadFixture("deposit"))).toMatchObject([
      { kind: "SOL_IN", counterparty: "3g7CEKw61YxiCo2xTV3AVqR5SeaX6d6NpwABRSggjq2S", swapSol: 750_000_000n, networkBaseFee: 0n },
    ]);
  });

  it("cashback-style payment pushed by the platform", () => {
    const tx = synthTx(
      [["AxiomPayout", 10_000_000_000n, 10_000_000_000n - 5000n - 12_345_678n, true], [W, 100_000_000n, 112_345_678n], [SYSTEM, 1n, 1n]],
      { fee: 5000n, instructions: [{ programIdIndex: 2, accounts: [0, 1], data: transferData(12_345_678n) }] },
    );
    expect(parseOk(tx)).toMatchObject([{ kind: "SOL_IN", counterparty: "AxiomPayout", swapSol: 12_345_678n, networkBaseFee: 0n }]);
  });

  it("cashback claimed by the wallet (wallet pays the fee)", () => {
    const tx = synthTx(
      [[W, 100_000_000n, 100_000_000n - 5000n + 12_345_678n, true], ["CashbackVault", 10_000_000_000n, 10_000_000_000n - 12_345_678n], [SYSTEM, 1n, 1n]],
      { fee: 5000n, instructions: [{ programIdIndex: 2, accounts: [1, 0], data: transferData(12_345_678n) }] },
    );
    expect(parseOk(tx)).toMatchObject([{ kind: "SOL_IN", counterparty: "CashbackVault", swapSol: 12_345_678n, networkBaseFee: 5000n }]);
  });

  it("withdrawal with a tip: the tip account is never the counterparty", () => {
    const tx = synthTx(
      [[W, 5_000_000_000n, 5_000_000_000n - 5000n - 1_000_000_000n - 1_000_000n, true], ["Exchange", 0n, 1_000_000_000n], [JITO_TIP, 1_000_000_000n, 1_001_000_000n], [SYSTEM, 1n, 1n]],
      {
        fee: 5000n,
        instructions: [
          { programIdIndex: 3, accounts: [0, 1], data: transferData(1_000_000_000n) },
          { programIdIndex: 3, accounts: [0, 2], data: transferData(1_000_000n) },
        ],
      },
    );
    expect(parseOk(tx)).toMatchObject([
      { kind: "SOL_OUT", counterparty: "Exchange", swapSol: -1_000_000_000n, tip: 1_000_000n, platformFee: 0n, networkBaseFee: 5000n },
    ]);
  });

  it("a fee-only transaction is OTHER", () => {
    const tx = synthTx([[W, 1_000_000n, 995_000n, true], ["ComputeBudget111111111111111111111111111111", 1n, 1n]], { fee: 5000n });
    expect(parseOk(tx)).toMatchObject([{ kind: "OTHER", counterparty: null, networkBaseFee: 5000n, swapSol: 0n }]);
  });
});
