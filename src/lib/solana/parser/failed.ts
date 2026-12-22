import { PUMPSWAP_PROGRAM, PUMP_FUN_PROGRAM, SWAP_INSTRUCTION_LAYOUTS } from "../programs";
import type { TrimmedTx } from "../types";
import { decodeBase58 } from "./base58";
import { blankEvent } from "./event";
import { allInstructions, networkFee } from "./fees";
import type { ParsedEvent, Venue } from "./types";

export interface SwapInstruction {
  venue: Venue;
  mint: string;
  quoteMint: string | null;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const venueOf = (program: string): Venue => (program === PUMP_FUN_PROGRAM ? "pump_curve" : "pumpswap");

/** Pump.fun / PumpSwap swap instructions (outer and inner) whose layout is known, with the mints read from it. */
export function swapInstructions(tx: TrimmedTx): SwapInstruction[] {
  const out: SwapInstruction[] = [];
  for (const ix of allInstructions(tx)) {
    const program = tx.accountKeys[ix.programIdIndex]?.pubkey ?? "";
    const layouts = SWAP_INSTRUCTION_LAYOUTS[program];
    if (!layouts) continue;
    const data = decodeBase58(ix.data);
    const layout = data && data.length >= 8 ? layouts[hex(data.subarray(0, 8))] : undefined;
    if (!layout) continue;
    const at = (pos: number | undefined) => {
      const index = pos === undefined ? undefined : ix.accounts[pos];
      return index === undefined ? null : (tx.accountKeys[index]?.pubkey ?? null);
    };
    const mint = at(layout.mint);
    if (mint) out.push({ venue: venueOf(program), mint, quoteMint: at(layout.quoteMint) });
  }
  return out;
}

/**
 * FAILED_SWAP when the transaction failed and a swap program is part of it, directly or as an account passed to a
 * router (a failed router call never reaches its inner instructions). Only the network fee was charged. The mint
 * comes from the swap instruction's layout, or is null when no known swap instruction names exactly one mint.
 */
export function failedSwapEvent(tx: TrimmedTx, wallet: string): ParsedEvent | null {
  if (tx.err === null || tx.err === undefined) return null;
  const programs = [PUMP_FUN_PROGRAM, PUMPSWAP_PROGRAM].filter((p) => tx.accountKeys.some((k) => k.pubkey === p));
  if (programs.length === 0) return null;

  const decoded = swapInstructions(tx);
  const mints = new Set(decoded.map((s) => s.mint));
  const venues = new Set(decoded.length > 0 ? decoded.map((s) => s.venue) : programs.map(venueOf));
  const fee = networkFee(tx, wallet);
  return {
    ...blankEvent(tx, "FAILED_SWAP"),
    mint: mints.size === 1 ? [...mints][0]! : null,
    venue: venues.size === 1 ? [...venues][0]! : "unknown",
    networkBaseFee: fee.base,
    priorityFee: fee.priority,
  };
}
