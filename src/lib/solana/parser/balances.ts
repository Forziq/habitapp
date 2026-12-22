import { WSOL_MINT } from "../programs";
import type { TrimmedTokenBalance, TrimmedTx } from "../types";

/** Index of the wallet in the full account key list, or -1 when it is not part of the transaction. */
export function walletIndex(tx: TrimmedTx, wallet: string): number {
  return tx.accountKeys.findIndex((k) => k.pubkey === wallet);
}

function amountsByAccount(balances: TrimmedTokenBalance[], wallet: string, wsolOnly: boolean) {
  const out = new Map<number, bigint>();
  for (const b of balances) {
    if (b.owner !== wallet) continue;
    if (wsolOnly && b.mint !== WSOL_MINT) continue;
    out.set(b.accountIndex, (out.get(b.accountIndex) ?? 0n) + BigInt(b.amount));
  }
  return out;
}

/**
 * Wallet SOL change in lamports: native balance change plus the change in wallet-owned wSOL accounts,
 * so wrapped and native SOL count as one.
 */
export function walletSolChange(tx: TrimmedTx, wallet: string): bigint {
  const w = walletIndex(tx, wallet);
  if (w < 0) return 0n;
  let delta = BigInt(tx.postBalances[w] ?? "0") - BigInt(tx.preBalances[w] ?? "0");
  for (const amount of amountsByAccount(tx.postTokenBalances, wallet, true).values()) delta += amount;
  for (const amount of amountsByAccount(tx.preTokenBalances, wallet, true).values()) delta -= amount;
  return delta;
}

export interface TokenChange {
  mint: string;
  /** Post minus pre, raw units (signed). */
  delta: bigint;
  decimals: number;
  /** Wallet-owned account with the largest absolute change (or the first seen). */
  tokenAccount: string;
}

/** Changes of every non-wSOL mint held by the wallet, across SPL Token and Token-2022 accounts. */
export function walletTokenChanges(tx: TrimmedTx, wallet: string): TokenChange[] {
  const byMint = new Map<string, TokenChange>();
  const perAccount = new Map<number, bigint>();
  const note = (b: TrimmedTokenBalance, sign: 1n | -1n) => {
    if (b.owner !== wallet || b.mint === WSOL_MINT) return;
    const signed = BigInt(b.amount) * sign;
    perAccount.set(b.accountIndex, (perAccount.get(b.accountIndex) ?? 0n) + signed);
    const existing = byMint.get(b.mint);
    if (existing) existing.delta += signed;
    else
      byMint.set(b.mint, {
        mint: b.mint,
        delta: signed,
        decimals: b.decimals,
        tokenAccount: tx.accountKeys[b.accountIndex]?.pubkey ?? "",
      });
  };
  tx.postTokenBalances.forEach((b) => note(b, 1n));
  tx.preTokenBalances.forEach((b) => note(b, -1n));

  const abs = (x: bigint) => (x < 0n ? -x : x);
  for (const change of byMint.values()) {
    let best = -1n;
    for (const b of [...tx.postTokenBalances, ...tx.preTokenBalances]) {
      if (b.owner !== wallet || b.mint !== change.mint) continue;
      const size = abs(perAccount.get(b.accountIndex) ?? 0n);
      if (size > best) {
        best = size;
        change.tokenAccount = tx.accountKeys[b.accountIndex]?.pubkey ?? change.tokenAccount;
      }
    }
  }
  return [...byMint.values()].filter((c) => c.delta !== 0n);
}

export interface RentChange {
  paid: bigint;
  refunded: bigint;
}

/**
 * Rent locked in wallet-owned token accounts opened (paid) or closed (refunded) by this transaction.
 * Accounts opened and closed within the same transaction never show up in the balance lists, so temporary
 * wSOL accounts cancel out. For wSOL accounts the wrapped amount is not rent.
 */
export function walletRentChange(tx: TrimmedTx, wallet: string): RentChange {
  const lamports = (list: string[], i: number) => BigInt(list[i] ?? "0");
  const rentOf = (b: TrimmedTokenBalance, total: bigint) => (b.mint === WSOL_MINT ? total - BigInt(b.amount) : total);
  let paid = 0n;
  let refunded = 0n;
  const seenPost = new Set<number>();
  for (const b of tx.postTokenBalances) {
    if (b.owner !== wallet || seenPost.has(b.accountIndex)) continue;
    seenPost.add(b.accountIndex);
    if (lamports(tx.preBalances, b.accountIndex) === 0n) paid += rentOf(b, lamports(tx.postBalances, b.accountIndex));
  }
  const seenPre = new Set<number>();
  for (const b of tx.preTokenBalances) {
    if (b.owner !== wallet || seenPre.has(b.accountIndex)) continue;
    seenPre.add(b.accountIndex);
    if (lamports(tx.postBalances, b.accountIndex) === 0n) refunded += rentOf(b, lamports(tx.preBalances, b.accountIndex));
  }
  return { paid, refunded };
}
