import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { type ParsedEvent, parseTransaction, solEffect, walletSolChange } from "@/lib/solana/parser";
import type { TrimmedInstruction, TrimmedTokenBalance, TrimmedTx } from "@/lib/solana/types";

export const FIXTURE_WALLET = "EjZ6Q8fkrasQ1aAZHiLkPzQqZFD9jNXvHryHRbbEi1YW";
export const SYSTEM = "11111111111111111111111111111111";
export const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

export const loadFixture = (name: string) =>
  JSON.parse(readFileSync(`tests/fixtures/solana/${name}.json`, "utf8")) as TrimmedTx;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function encodeBase58(bytes: Uint8Array): string {
  let value = 0n;
  for (const b of bytes) value = value * 256n + BigInt(b);
  let out = "";
  while (value > 0n) {
    out = ALPHABET[Number(value % 58n)]! + out;
    value /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** Data of a System Program `Transfer` of `lamports`. */
export function transferData(lamports: bigint): string {
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 2, true);
  view.setBigUint64(4, lamports, true);
  return encodeBase58(bytes);
}

/** [pubkey, pre lamports, post lamports, signer?]; the first entry is the fee payer. */
export type SynthAccount = [string, bigint, bigint, boolean?];

export function synthTx(
  accounts: SynthAccount[],
  opts: {
    fee?: bigint;
    err?: unknown;
    pre?: TrimmedTokenBalance[];
    post?: TrimmedTokenBalance[];
    instructions?: TrimmedInstruction[];
  } = {},
): TrimmedTx {
  return {
    signature: "synthetic",
    slot: 1,
    blockTime: 1_700_000_000,
    err: opts.err ?? null,
    fee: String(opts.fee ?? 0n),
    accountKeys: accounts.map(([pubkey, , , signer]) => ({ pubkey, signer: signer ?? false, writable: true })),
    loadedAddresses: { writable: [], readonly: [] },
    preBalances: accounts.map(([, pre]) => String(pre)),
    postBalances: accounts.map(([, , post]) => String(post)),
    preTokenBalances: opts.pre ?? [],
    postTokenBalances: opts.post ?? [],
    instructions: opts.instructions ?? [],
    innerInstructions: [],
  };
}

export const tokenBalance = (accountIndex: number, mint: string, owner: string, amount: bigint, decimals = 6) => ({
  accountIndex,
  mint,
  owner,
  programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  amount: String(amount),
  decimals,
});

/** Parses and asserts the result is not `failed`, events are numbered, and they reconcile to the wallet's SOL change. */
export function parseOk(tx: TrimmedTx, wallet = FIXTURE_WALLET): ParsedEvent[] {
  const result = parseTransaction(tx, wallet);
  expect(result.error).toBeNull();
  const effect = result.events.reduce((sum, e) => sum + solEffect(e), 0n);
  expect(effect, "events reconcile to the wallet's SOL change").toBe(walletSolChange(tx, wallet));
  result.events.forEach((e, i) => expect(e.eventIndex).toBe(i));
  return result.events;
}
