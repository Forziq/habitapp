import { PUMPSWAP_PROGRAM, PUMP_FUN_PROGRAM } from "../programs";
import type { TrimmedTx } from "../types";
import { walletRentChange, walletSolChange, walletTokenChanges } from "./balances";
import { allInstructions, networkFee, splitOutgoingTransfers } from "./fees";
import { PARSER_VERSION } from "./event";
import type { ParsedEvent, Venue } from "./types";

/** Accounts referenced by Pump.fun / PumpSwap instructions, and which of the two programs appear. */
export function swapProgramFootprint(tx: TrimmedTx) {
  const accounts = new Set<number>();
  const venues = new Set<Venue>();
  for (const ix of allInstructions(tx)) {
    const program = tx.accountKeys[ix.programIdIndex]?.pubkey;
    if (program !== PUMP_FUN_PROGRAM && program !== PUMPSWAP_PROGRAM) continue;
    venues.add(program === PUMP_FUN_PROGRAM ? "pump_curve" : "pumpswap");
    ix.accounts.forEach((a) => accounts.add(a));
  }
  return { accounts, venues };
}

/**
 * BUY or SELL of exactly one non-wSOL mint on the bonding curve or PumpSwap, or null when the transaction is not
 * such a swap (failed, no swap program, both venues, several mints, or a direction that contradicts the SOL leg).
 */
export function parseSwap(tx: TrimmedTx, wallet: string): ParsedEvent | null {
  if (tx.err !== null && tx.err !== undefined) return null;
  const { accounts, venues } = swapProgramFootprint(tx);
  if (venues.size !== 1) return null;

  const changes = walletTokenChanges(tx, wallet);
  if (changes.length !== 1) return null;
  const change = changes[0]!;

  const fee = networkFee(tx, wallet);
  const { tip, platformFee } = splitOutgoingTransfers(tx, wallet, accounts);
  const rent = walletRentChange(tx, wallet);
  const swapSol =
    walletSolChange(tx, wallet) + fee.base + fee.priority + tip + platformFee + rent.paid - rent.refunded;

  const isBuy = change.delta > 0n && swapSol < 0n;
  const isSell = change.delta < 0n && swapSol > 0n;
  if (!isBuy && !isSell) return null;

  return {
    signature: tx.signature,
    eventIndex: 0,
    slot: tx.slot,
    blockTime: tx.blockTime,
    kind: isBuy ? "BUY" : "SELL",
    mint: change.mint,
    tokenAccount: change.tokenAccount,
    tokenAmountRaw: change.delta < 0n ? -change.delta : change.delta,
    tokenDecimals: change.decimals,
    swapSol,
    networkBaseFee: fee.base,
    priorityFee: fee.priority,
    tip,
    platformFee,
    rentPaid: rent.paid,
    rentRefunded: rent.refunded,
    venue: [...venues][0]!,
    counterparty: null,
    parserVersion: PARSER_VERSION,
    flags: {},
  };
}
