import { LAMPORTS_PER_SIGNATURE, SYSTEM_PROGRAM, isTipAccount } from "../programs";
import type { TrimmedInstruction, TrimmedTx } from "../types";
import { decodeBase58 } from "./base58";

export interface NetworkFee {
  base: bigint;
  priority: bigint;
}

/** Only the fee payer (first account) pays the network fee; base fee is 5000 lamports per signature. */
export function networkFee(tx: TrimmedTx, wallet: string): NetworkFee {
  if (tx.accountKeys[0]?.pubkey !== wallet) return { base: 0n, priority: 0n };
  const fee = BigInt(tx.fee);
  const signatures = BigInt(tx.accountKeys.filter((k) => k.signer).length);
  const expectedBase = LAMPORTS_PER_SIGNATURE * signatures;
  const base = fee < expectedBase ? fee : expectedBase;
  return { base, priority: fee - base };
}

/** Every instruction, outer first and then inner in execution order. */
export function allInstructions(tx: TrimmedTx): TrimmedInstruction[] {
  return [...tx.instructions, ...tx.innerInstructions.flatMap((g) => g.instructions)];
}

export interface SystemTransfer {
  from: number;
  to: number;
  lamports: bigint;
}

const SYSTEM_TRANSFER = 2;

/** System Program `Transfer` instructions (outer and inner). */
export function systemTransfers(tx: TrimmedTx): SystemTransfer[] {
  const out: SystemTransfer[] = [];
  for (const ix of allInstructions(tx)) {
    if (tx.accountKeys[ix.programIdIndex]?.pubkey !== SYSTEM_PROGRAM || ix.accounts.length < 2) continue;
    const data = decodeBase58(ix.data);
    if (!data || data.length !== 12) continue;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(0, true) !== SYSTEM_TRANSFER) continue;
    out.push({ from: ix.accounts[0]!, to: ix.accounts[1]!, lamports: view.getBigUint64(4, true) });
  }
  return out;
}

export interface OutgoingSplit {
  tip: bigint;
  platformFee: bigint;
}

/**
 * Splits the wallet's outgoing System transfers into tip and platform fee. Transfers into the swap program's own
 * accounts (curve, pool vaults, protocol and creator fee recipients) are the swap leg, and transfers into
 * wallet-owned token accounts or accounts that end the transaction empty (temporary wSOL) are wrapping, so
 * neither is a fee.
 */
export function splitOutgoingTransfers(tx: TrimmedTx, wallet: string, swapAccounts: ReadonlySet<number>): OutgoingSplit {
  const walletOwned = new Set<number>();
  for (const b of [...tx.preTokenBalances, ...tx.postTokenBalances]) if (b.owner === wallet) walletOwned.add(b.accountIndex);

  let tip = 0n;
  let platformFee = 0n;
  for (const t of systemTransfers(tx)) {
    if (tx.accountKeys[t.from]?.pubkey !== wallet) continue;
    const to = tx.accountKeys[t.to]?.pubkey;
    if (!to || to === wallet) continue;
    if (isTipAccount(to)) tip += t.lamports;
    else if (swapAccounts.has(t.to) || walletOwned.has(t.to)) continue;
    else if (BigInt(tx.postBalances[t.to] ?? "0") === 0n) continue;
    else platformFee += t.lamports;
  }
  return { tip, platformFee };
}
