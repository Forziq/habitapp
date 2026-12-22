import Decimal from "decimal.js";
import type { EngineCorrection, EngineEvent, EngineSettings } from "@/lib/positions/types";
import type { EventKind } from "@/lib/solana/parser/types";

export const WALLET_ID = "wallet-1";
export const MINT = "MintA";
export const SOL = 1_000_000_000n;
/** One whole token of a 6-decimal Pump.fun mint. */
export const TOKEN = 1_000_000n;
export const T0 = new Date("2026-01-01T12:00:00Z");

export const settings = (overrides: Partial<EngineSettings> = {}): EngineSettings => ({
  walletId: WALLET_ID,
  breakevenPct: new Decimal(1),
  dustPct: new Decimal(1),
  dustSolLamports: 1_000_000n,
  tokens: { [MINT]: { decimals: 6, supplyRaw: 1_000_000_000n * TOKEN, chainCreatedAt: new Date(T0.getTime() - 3600_000) } },
  ...overrides,
});

interface EvOpts {
  /** Seconds after T0; also used as the slot. */
  t: number;
  mint?: string | null;
  /** Defaults to the mint's (single) associated token account. */
  account?: string | null;
  tokens?: bigint;
  sol?: bigint;
  fees?: Partial<Pick<EngineEvent, "networkBaseFee" | "priorityFee" | "tip" | "platformFee">>;
  rentPaid?: bigint;
  rentRefunded?: bigint;
  sig?: string;
  index?: number;
}

let nextId = 1n;

export function ev(kind: EventKind, o: EvOpts): EngineEvent {
  const id = nextId++;
  const mint = o.mint === undefined ? MINT : o.mint;
  return {
    id,
    signature: o.sig ?? `sig${String(o.t).padStart(6, "0")}`,
    eventIndex: o.index ?? 0,
    slot: BigInt(o.t),
    blockTime: new Date(T0.getTime() + o.t * 1000),
    kind,
    mint,
    tokenAccount: o.account !== undefined ? o.account : mint && `${mint}-ata`,
    tokenAmountRaw: o.tokens ?? 0n,
    tokenDecimals: kind === "BUY" || kind === "SELL" ? 6 : null,
    swapSol: o.sol ?? 0n,
    networkBaseFee: o.fees?.networkBaseFee ?? 0n,
    priorityFee: o.fees?.priorityFee ?? 0n,
    tip: o.fees?.tip ?? 0n,
    platformFee: o.fees?.platformFee ?? 0n,
    rentPaid: o.rentPaid ?? 0n,
    rentRefunded: o.rentRefunded ?? 0n,
    venue: "pump_curve",
  };
}

/** Buys `tokens` whole tokens for `sol` lamports. */
export const buy = (t: number, tokens: bigint, sol: bigint, extra: Omit<EvOpts, "t" | "tokens" | "sol"> = {}) =>
  ev("BUY", { t, tokens: tokens * TOKEN, sol: -sol, ...extra });

/** Sells `tokens` whole tokens for `sol` lamports. */
export const sell = (t: number, tokens: bigint, sol: bigint, extra: Omit<EvOpts, "t" | "tokens" | "sol"> = {}) =>
  ev("SELL", { t, tokens: tokens * TOKEN, sol, ...extra });

export const failed = (t: number, fee = 5000n, mint: string | null = MINT) =>
  ev("FAILED_SWAP", { t, mint, fees: { networkBaseFee: fee } });

/** Deterministic Fisher–Yates shuffle (mulberry32). */
export function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export const tokenIn = (t: number, tokens: bigint, extra: Omit<EvOpts, "t" | "tokens"> = {}) =>
  ev("TOKEN_IN", { t, tokens: tokens * TOKEN, ...extra });

export const tokenOut = (t: number, tokens: bigint, extra: Omit<EvOpts, "t" | "tokens"> = {}) =>
  ev("TOKEN_OUT", { t, tokens: tokens * TOKEN, ...extra });

export const reclaim = (t: number, refund: bigint, extra: Omit<EvOpts, "t" | "rentRefunded"> = {}) =>
  ev("RENT_RECLAIM", { t, rentRefunded: refund, ...extra });

/** The position key of a position opened by the default-signature event at `t`. */
export const keyAt = (t: number, mint = MINT) => `${WALLET_ID}:${mint}:sig${String(t).padStart(6, "0")}`;

let nextCorrection = 1;

/** A correction created `n` seconds after T0 (creation order decides which of two conflicting corrections wins). */
export function correction(type: EngineCorrection["type"], payload: unknown, n = nextCorrection): EngineCorrection {
  const id = `c${nextCorrection++}`;
  return { id, type, payload, createdAt: new Date(T0.getTime() + n * 1000) };
}
