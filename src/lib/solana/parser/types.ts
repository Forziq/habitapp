export const EVENT_KINDS = ["BUY", "SELL", "FAILED_SWAP", "RENT_RECLAIM", "TOKEN_IN", "TOKEN_OUT", "SOL_IN", "SOL_OUT", "UNSUPPORTED", "OTHER"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const VENUES = ["pump_curve", "pumpswap", "unknown"] as const;
export type Venue = (typeof VENUES)[number];

/** What one transaction did, or one part of it. Amounts are lamports or raw token units. */
export interface ParsedEvent {
  signature: string;
  eventIndex: number;
  slot: number;
  blockTime: number | null;
  kind: EventKind;
  mint: string | null;
  tokenAccount: string | null;
  /** Absolute raw token amount that moved (always ≥ 0). */
  tokenAmountRaw: bigint;
  tokenDecimals: number | null;
  /** Signed SOL leg of the swap: negative for a BUY, positive for a SELL. */
  swapSol: bigint;
  networkBaseFee: bigint;
  priorityFee: bigint;
  tip: bigint;
  platformFee: bigint;
  rentPaid: bigint;
  rentRefunded: bigint;
  venue: Venue;
  counterparty: string | null;
  parserVersion: number;
  flags: Record<string, unknown>;
}
