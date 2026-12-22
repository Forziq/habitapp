import type Decimal from "decimal.js";
import type { EventKind, Venue } from "@/lib/solana/parser/types";

/** One `parsed_events` row as the engine needs it. Amounts are lamports or raw token units. */
export interface EngineEvent {
  id: bigint;
  signature: string;
  eventIndex: number;
  slot: bigint;
  blockTime: Date;
  kind: EventKind;
  mint: string | null;
  tokenAccount: string | null;
  tokenAmountRaw: bigint | null;
  tokenDecimals: number | null;
  /** Negative for a BUY, positive for a SELL. */
  swapSol: bigint;
  networkBaseFee: bigint;
  priorityFee: bigint;
  tip: bigint;
  platformFee: bigint;
  rentPaid: bigint;
  rentRefunded: bigint;
  venue: Venue;
}

export const CORRECTION_TYPES = ["MERGE", "SPLIT_AT", "EXCLUDE_EVENT", "WRITE_OFF", "RENT_LINK", "RENT_UNLINK", "VOID"] as const;
export type CorrectionType = (typeof CORRECTION_TYPES)[number];

/** One `corrections` row. Payload shapes are validated in `corrections.ts`. */
export interface EngineCorrection {
  id: string;
  type: CorrectionType;
  payload: unknown;
  createdAt: Date;
}

export interface TokenInfo {
  decimals: number | null;
  supplyRaw: bigint | null;
  chainCreatedAt: Date | null;
}

export interface EngineSettings {
  walletId: string;
  /** Percent, e.g. `1` means ±1%. */
  breakevenPct: Decimal;
  /** Percent of peak quantity, e.g. `1` means 1%. */
  dustPct: Decimal;
  dustSolLamports: bigint;
  tokens?: Readonly<Record<string, TokenInfo>>;
}

export const POSITION_STATUSES = ["open", "closed", "written_off", "transferred"] as const;
export type PositionStatus = (typeof POSITION_STATUSES)[number];
export const POSITION_OUTCOMES = ["win", "loss", "breakeven"] as const;
export type PositionOutcome = (typeof POSITION_OUTCOMES)[number];
export const LINK_ROLES = ["fill", "failed", "rent_paid", "rent_refund"] as const;
export type LinkRole = (typeof LINK_ROLES)[number];

export interface PositionLink {
  parsedEventId: bigint;
  role: LinkRole;
}

/** Mirrors a `positions` row (minus `id` and `rebuiltAt`) plus its event links. */
export interface Position {
  positionKey: string;
  walletId: string;
  mint: string;
  status: PositionStatus;
  reentryOf: string | null;
  openedAt: Date;
  closedAt: Date | null;
  holdingSeconds: number | null;

  buyCount: number;
  sellCount: number;
  failedCount: number;

  qtyBoughtRaw: bigint;
  qtySoldRaw: bigint;
  qtyHeldRaw: bigint;
  solIn: bigint;
  solOut: bigint;
  basisRemaining: bigint;
  peakCapital: bigint;

  /** SOL per whole token. */
  avgEntryPrice: Decimal | null;
  avgExitPrice: Decimal | null;
  entryMcSol: Decimal | null;
  exitMcSol: Decimal | null;

  feeNetwork: bigint;
  feePriority: bigint;
  feeTip: bigint;
  feePlatform: bigint;
  feeFailed: bigint;
  feesTotal: bigint;

  grossPnl: bigint;
  netPnl: bigint;
  roi: Decimal | null;
  outcome: PositionOutcome | null;

  rentPaid: bigint;
  rentRefunded: bigint;

  entryVenue: Venue;
  tokenAgeAtEntrySeconds: number | null;
  flags: Record<string, unknown>;
  links: PositionLink[];
}

/** A failed attempt that belongs to no position. Its fees still count in the dashboard's total fees. */
export interface OrphanFee {
  parsedEventId: bigint;
  mint: string | null;
  blockTime: Date;
  fee: bigint;
}

/** Rent that belongs to no position (no resolvable position, or unlinked by a correction): the Unlinked SOL queue. */
export interface UnlinkedRent {
  parsedEventId: bigint;
  mint: string | null;
  blockTime: Date;
  rentPaid: bigint;
  rentRefunded: bigint;
  reason: "no_position" | "unlinked";
}

export interface EngineResult {
  positions: Position[];
  orphanFees: OrphanFee[];
  unlinkedRent: UnlinkedRent[];
  /** Ids of corrections that had no effect (invalid payload, or a key, event or signature that no longer matches). */
  skippedCorrections: string[];
}
