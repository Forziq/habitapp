import type { TrimmedTx } from "../types";
import type { EventKind, ParsedEvent } from "./types";

export const PARSER_VERSION = 1;

/** An event of `kind` with every amount at zero; builders fill in what they know. */
export function blankEvent(tx: TrimmedTx, kind: EventKind): ParsedEvent {
  return {
    signature: tx.signature,
    eventIndex: 0,
    slot: tx.slot,
    blockTime: tx.blockTime,
    kind,
    mint: null,
    tokenAccount: null,
    tokenAmountRaw: 0n,
    tokenDecimals: null,
    swapSol: 0n,
    networkBaseFee: 0n,
    priorityFee: 0n,
    tip: 0n,
    platformFee: 0n,
    rentPaid: 0n,
    rentRefunded: 0n,
    venue: "unknown",
    counterparty: null,
    parserVersion: PARSER_VERSION,
    flags: {},
  };
}

/** The wallet SOL change an event accounts for. Summed over a transaction's events it equals `walletSolChange`. */
export function solEffect(e: ParsedEvent): bigint {
  return e.swapSol - e.networkBaseFee - e.priorityFee - e.tip - e.platformFee - e.rentPaid + e.rentRefunded;
}

/**
 * Puts whatever SOL change the fee and rent fields do not explain into `swapSol` of `events[target]`, so the
 * reconciliation invariant holds for every transaction.
 */
export function settle(events: ParsedEvent[], walletSolDelta: bigint, target: number): ParsedEvent[] {
  const explained = events.reduce((sum, e) => sum + solEffect(e), 0n);
  const e = events[target];
  if (e) e.swapSol += walletSolDelta - explained;
  return events;
}
