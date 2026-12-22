import { isTipAccount } from "../programs";
import type { TrimmedTx } from "../types";
import type { TokenChange } from "./balances";
import { blankEvent } from "./event";
import { systemTransfers } from "./fees";
import type { WalletTokenAccount } from "./rent";
import type { ParsedEvent } from "./types";

/** One TOKEN_IN or TOKEN_OUT per changed mint, carrying the rent of that mint's wallet accounts. */
export function tokenTransferEvents(tx: TrimmedTx, changes: TokenChange[], accounts: WalletTokenAccount[]): ParsedEvent[] {
  return changes.map((c) => {
    const own = accounts.filter((a) => a.mint === c.mint);
    return {
      ...blankEvent(tx, c.delta > 0n ? "TOKEN_IN" : "TOKEN_OUT"),
      mint: c.mint,
      tokenAccount: c.tokenAccount,
      tokenAmountRaw: c.delta < 0n ? -c.delta : c.delta,
      tokenDecimals: c.decimals,
      rentPaid: own.reduce((sum, a) => sum + a.rentPaid, 0n),
      rentRefunded: own.reduce((sum, a) => sum + a.rentRefunded, 0n),
    };
  });
}

/**
 * The other party of the largest System transfer into (`in`) or out of (`out`) the wallet. Tip accounts are never
 * the counterparty. Null when SOL moved without a System transfer (for example through a program's own account).
 */
export function largestCounterparty(tx: TrimmedTx, wallet: string, direction: "in" | "out"): string | null {
  let best: { other: string; lamports: bigint } | null = null;
  for (const t of systemTransfers(tx)) {
    const from = tx.accountKeys[t.from]?.pubkey;
    const to = tx.accountKeys[t.to]?.pubkey;
    const other = direction === "in" ? (to === wallet ? from : undefined) : from === wallet ? to : undefined;
    if (!other || other === wallet || isTipAccount(other)) continue;
    if (!best || t.lamports > best.lamports) best = { other, lamports: t.lamports };
  }
  return best?.other ?? null;
}
