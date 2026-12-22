import { largestIndex } from "@/lib/solana/allocate";
import { WSOL_MINT } from "../programs";
import type { TrimmedTx } from "../types";
import { type TokenChange, walletRentChange, walletSolChange, walletTokenChanges } from "./balances";
import { blankEvent, settle } from "./event";
import { failedSwapEvent, swapInstructions } from "./failed";
import { networkFee, splitOutgoingTransfers } from "./fees";
import { rentReclaimEvents, walletTokenAccounts } from "./rent";
import { parseSwap, swapProgramFootprint } from "./swap";
import { largestCounterparty, tokenTransferEvents } from "./transfers";
import type { EventKind, ParsedEvent } from "./types";

const NO_ACCOUNTS: ReadonlySet<number> = new Set();
const sum = (values: bigint[]) => values.reduce((a, v) => a + v, 0n);

/**
 * Classifies a transaction the wallet is part of. Every path ends in `settle`, so the
 * events always reconcile to the wallet's SOL change; for non-swap events the unexplained part (a transfer amount,
 * rent paid for someone else's account) sits in `swapSol`.
 */
export function classifyTransaction(tx: TrimmedTx, wallet: string): ParsedEvent[] {
  const dSol = walletSolChange(tx, wallet);
  if (tx.err !== null && tx.err !== undefined) return settle([failedSwapEvent(tx, wallet) ?? feeOnly(tx, wallet, "OTHER")], dSol, 0);
  if (swapProgramFootprint(tx).venues.size > 0) return swapOrUnsupported(tx, wallet, dSol);
  return nonSwap(tx, wallet, dSol);
}

function feeOnly(tx: TrimmedTx, wallet: string, kind: EventKind): ParsedEvent {
  const fee = networkFee(tx, wallet);
  return { ...blankEvent(tx, kind), networkBaseFee: fee.base, priorityFee: fee.priority };
}

const mixedDirections = (changes: TokenChange[]) => changes.some((c) => c.delta > 0n) && changes.some((c) => c.delta < 0n);
const multiMintReason = (changes: TokenChange[]) =>
  changes.length === 2 && mixedDirections(changes) ? "token_to_token" : "multi_mint";

/** UNSUPPORTED with fees and rent; the mint is only named when exactly one changed. */
function unsupported(tx: TrimmedTx, wallet: string, changes: TokenChange[], reason: string, swapAccounts: ReadonlySet<number>) {
  const only = changes.length === 1 ? changes[0] : undefined;
  const { tip, platformFee } = splitOutgoingTransfers(tx, wallet, swapAccounts);
  const rent = walletRentChange(tx, wallet);
  const event: ParsedEvent = {
    ...feeOnly(tx, wallet, "UNSUPPORTED"),
    mint: only?.mint ?? null,
    tokenAccount: only?.tokenAccount ?? null,
    tokenAmountRaw: only ? (only.delta < 0n ? -only.delta : only.delta) : 0n,
    tokenDecimals: only?.decimals ?? null,
    tip,
    platformFee,
    rentPaid: rent.paid,
    rentRefunded: rent.refunded,
    flags: { reason, mints: changes.map((c) => c.mint) },
  };
  return event;
}

function swapOrUnsupported(tx: TrimmedTx, wallet: string, dSol: bigint): ParsedEvent[] {
  const { accounts, venues } = swapProgramFootprint(tx);
  const nonSolQuote = swapInstructions(tx).some((s) => s.quoteMint !== null && s.quoteMint !== WSOL_MINT);
  const swap = nonSolQuote ? null : parseSwap(tx, wallet);
  if (swap) return [swap];

  const changes = walletTokenChanges(tx, wallet);
  const reason = nonSolQuote
    ? "non_sol_quote"
    : venues.size > 1
      ? "multi_venue"
      : changes.length >= 2
        ? multiMintReason(changes)
        : changes.length === 0
          ? "no_token_change"
          : "direction_mismatch";
  const event = unsupported(tx, wallet, changes, reason, accounts);
  if (venues.size === 1) event.venue = [...venues][0]!;
  return settle([event], dSol, 0);
}

function nonSwap(tx: TrimmedTx, wallet: string, dSol: bigint): ParsedEvent[] {
  const fee = networkFee(tx, wallet);
  const { tip, platformFee } = splitOutgoingTransfers(tx, wallet, NO_ACCOUNTS);
  const changes = walletTokenChanges(tx, wallet);
  const accounts = walletTokenAccounts(tx, wallet);
  const changed = new Set(changes.map((c) => c.mint));
  const idle = accounts.filter((a) => !changed.has(a.mint));
  const idleRentPaid = sum(idle.map((a) => a.rentPaid));
  const closedIdle = idle.filter((a) => a.rentRefunded > 0n);

  if (changes.length > 0) {
    // Tokens moving against SOL (platform fees aside), or mints moving in opposite directions, is a trade on a
    // venue this journal does not support, not a transfer.
    const rent = walletRentChange(tx, wallet);
    const solLeg = dSol + fee.base + fee.priority + tip + rent.paid - rent.refunded;
    const tokensIn = changes[0]!.delta > 0n;
    if (mixedDirections(changes)) return settle([unsupported(tx, wallet, changes, multiMintReason(changes), NO_ACCOUNTS)], dSol, 0);
    if (tokensIn ? solLeg < 0n : solLeg > 0n) return settle([unsupported(tx, wallet, changes, "unknown_venue", NO_ACCOUNTS)], dSol, 0);

    const noFees = { base: 0n, priority: 0n, tip: 0n, platformFee: 0n };
    const events = [...tokenTransferEvents(tx, changes, accounts), ...rentReclaimEvents(tx, closedIdle, noFees)];
    const first = events[0]!;
    Object.assign(first, { networkBaseFee: fee.base, priorityFee: fee.priority, tip, rentPaid: first.rentPaid + idleRentPaid });
    return settle(events, dSol, 0);
  }

  if (closedIdle.length > 0) {
    const events = rentReclaimEvents(tx, closedIdle, { base: fee.base, priority: fee.priority, tip, platformFee });
    const target = largestIndex(closedIdle.map((a) => a.rentRefunded));
    events[target]!.rentPaid += idleRentPaid;
    return settle(events, dSol, target);
  }

  // SOL only. Outgoing transfers are the payment itself here, so nothing counts as a platform fee.
  const solLeg = dSol + fee.base + fee.priority + tip + idleRentPaid;
  const kind: EventKind = solLeg > 0n ? "SOL_IN" : solLeg < 0n ? "SOL_OUT" : "OTHER";
  const event: ParsedEvent = {
    ...feeOnly(tx, wallet, kind),
    tip,
    rentPaid: idleRentPaid,
    counterparty: kind === "OTHER" ? null : largestCounterparty(tx, wallet, kind === "SOL_IN" ? "in" : "out"),
  };
  return settle([event], dSol, 0);
}
