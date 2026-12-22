import { allocateProRata } from "@/lib/solana/allocate";
import { WSOL_MINT } from "../programs";
import type { TrimmedTokenBalance, TrimmedTx } from "../types";
import { blankEvent } from "./event";
import type { ParsedEvent } from "./types";

export interface WalletTokenAccount {
  pubkey: string;
  mint: string;
  decimals: number;
  /** Rent locked when this transaction opened the account. */
  rentPaid: bigint;
  /** Rent returned when this transaction closed the account. */
  rentRefunded: bigint;
}

/**
 * Wallet-owned token accounts in the balance lists, with the rent each one paid or refunded (same rules as
 * `walletRentChange`, per account). For wSOL accounts the wrapped amount is not rent.
 */
export function walletTokenAccounts(tx: TrimmedTx, wallet: string): WalletTokenAccount[] {
  const lamports = (list: string[], i: number) => BigInt(list[i] ?? "0");
  const rentOf = (b: TrimmedTokenBalance, total: bigint) => (b.mint === WSOL_MINT ? total - BigInt(b.amount) : total);
  const byIndex = new Map<number, WalletTokenAccount>();
  const entry = (b: TrimmedTokenBalance) => {
    let account = byIndex.get(b.accountIndex);
    if (!account) {
      const pubkey = tx.accountKeys[b.accountIndex]?.pubkey ?? "";
      account = { pubkey, mint: b.mint, decimals: b.decimals, rentPaid: 0n, rentRefunded: 0n };
      byIndex.set(b.accountIndex, account);
    }
    return account;
  };
  for (const b of tx.preTokenBalances) {
    if (b.owner !== wallet) continue;
    const account = entry(b);
    if (lamports(tx.postBalances, b.accountIndex) === 0n) account.rentRefunded = rentOf(b, lamports(tx.preBalances, b.accountIndex));
  }
  for (const b of tx.postTokenBalances) {
    if (b.owner !== wallet) continue;
    const account = entry(b);
    if (lamports(tx.preBalances, b.accountIndex) === 0n) account.rentPaid = rentOf(b, lamports(tx.postBalances, b.accountIndex));
  }
  return [...byIndex.values()];
}

export interface ReclaimFees {
  base: bigint;
  priority: bigint;
  tip: bigint;
  platformFee: bigint;
}

/**
 * One RENT_RECLAIM per closed account (mint from the pre balances). Every fee component, including any reclaim fee
 * charged by the platform, is shared across the accounts in proportion to their refunds; integer remainders go to
 * the largest refund.
 */
export function rentReclaimEvents(tx: TrimmedTx, closed: WalletTokenAccount[], fees: ReclaimFees): ParsedEvent[] {
  const weights = closed.map((a) => a.rentRefunded);
  const [base, priority, tip, platformFee] = [fees.base, fees.priority, fees.tip, fees.platformFee].map((total) =>
    allocateProRata(total, weights),
  );
  return closed.map((a, i) => ({
    ...blankEvent(tx, "RENT_RECLAIM"),
    mint: a.mint,
    tokenAccount: a.pubkey,
    tokenDecimals: a.decimals,
    rentRefunded: a.rentRefunded,
    networkBaseFee: base![i]!,
    priorityFee: priority![i]!,
    tip: tip![i]!,
    platformFee: platformFee![i]!,
  }));
}
