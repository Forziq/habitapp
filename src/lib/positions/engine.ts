import { absBig, maxBig } from "@/lib/solana/lamports";
import {
  compileCorrections,
  dueWriteOff,
  isExcluded,
  isVoided,
  mergesInto,
  reopen,
  skippedCorrections,
  splitsAt,
  type Directives,
} from "./corrections";
import {
  addFees,
  compareEvents,
  eventFee,
  finalise,
  isDust,
  link,
  newAcc,
  removeAtCost,
  type PositionAcc,
} from "./metrics";
import { hasRent, linkRent } from "./rent";
import { addToStock, applyTokenIn, applyTokenOut, carryStock, emptyStock, takeFromStock } from "./transfers";
import type { EngineCorrection, EngineEvent, EngineResult, EngineSettings, OrphanFee, PositionStatus } from "./types";

export { compareEvents };

/** A failed attempt with no open position attaches to a position of the same mint opened this soon after it. */
export const FAILED_ATTACH_WINDOW_MS = 10 * 60 * 1000;

/** Events a SPLIT_AT can start a new position at (they change the held quantity). */
export const QTY_KINDS: ReadonlySet<string> = new Set(["BUY", "SELL", "TOKEN_IN", "TOKEN_OUT"]);

/**
 * Rebuilds every position from parsed events using average-cost accounting, replaying the
 * corrections and linking rent. Pure and deterministic: the input is sorted here, so its order does not
 * matter.
 */
export function buildPositions(
  events: readonly EngineEvent[],
  corrections: readonly EngineCorrection[],
  settings: EngineSettings,
): EngineResult {
  const directives = compileCorrections(corrections);
  const sorted = events.filter((e) => !isExcluded(directives, e)).sort(compareEvents);
  const byMint = new Map<string, EngineEvent[]>();
  const orphans: EngineEvent[] = [];
  for (const e of sorted) {
    if (e.mint === null) {
      if (e.kind === "FAILED_SWAP") orphans.push(e);
      continue;
    }
    const list = byMint.get(e.mint) ?? [];
    list.push(e);
    byMint.set(e.mint, list);
  }

  const keys = new Set<string>();
  const accs: PositionAcc[] = [];
  for (const list of byMint.values()) accs.push(...replayMint(list, settings, directives, keys, orphans));
  accs.sort((a, b) => compareEvents(a.openEvent, b.openEvent));
  const unlinkedRent = linkRent(accs, sorted.filter(hasRent), directives);
  // VOID drops the position after rent linking, so its rent leaves the totals with it instead of going to Unlinked SOL.
  const kept = accs.filter((acc) => !isVoided(directives, acc));

  orphans.sort(compareEvents);
  return {
    positions: kept.map((acc) => finalise(acc, settings)),
    orphanFees: orphans.map(toOrphanFee),
    unlinkedRent,
    skippedCorrections: skippedCorrections(corrections, directives),
  };
}

function toOrphanFee(e: EngineEvent): OrphanFee {
  return { parsedEventId: e.id, mint: e.mint, blockTime: e.blockTime, fee: eventFee(e) };
}

/** Replays one mint's events (already in chain order). Unattached failed attempts are pushed onto `orphans`. */
function replayMint(
  events: readonly EngineEvent[],
  settings: EngineSettings,
  d: Directives,
  keys: Set<string>,
  orphans: EngineEvent[],
): PositionAcc[] {
  const positions: PositionAcc[] = [];
  let open: PositionAcc | null = null;
  let pendingFailed: EngineEvent[] = [];
  let stock = emptyStock();

  const openAt = (e: EngineEvent): PositionAcc => {
    const prev = positions.at(-1) ?? null;
    const key = keyFor(settings.walletId, e, keys);
    let acc: PositionAcc;
    if (prev && mergesInto(d, prev, key)) {
      // MERGE: the position that would open here continues the previous one under its (older) key.
      reopen(prev, key);
      acc = prev;
    } else {
      keys.add(key);
      acc = newAcc(key, e, prev?.key ?? null);
      // Dust left over from the previous position moves into the new one at zero cost.
      if (prev && prev.qty > 0n) {
        acc.qty = prev.qty;
        acc.peakQty = prev.qty;
        acc.flags.dust_carried_in = prev.qty.toString();
        prev.qty = 0n;
      }
      positions.push(acc);
    }
    carryStock(acc, stock);
    stock = emptyStock();
    for (const f of pendingFailed) {
      if (e.blockTime.getTime() - f.blockTime.getTime() <= FAILED_ATTACH_WINDOW_MS) attachFailed(acc, f);
      else orphans.push(f);
    }
    pendingFailed = [];
    return acc;
  };

  const closeIfDust = (acc: PositionAcc, e: EngineEvent, status: PositionStatus): void => {
    if (!isDust(acc, settings)) return;
    close(acc, e.blockTime, status);
    open = null;
  };

  for (const e of events) {
    const writeOffAt = open && dueWriteOff(d, open, e.blockTime);
    if (open && writeOffAt) {
      close(open, writeOffAt, "written_off");
      open = null;
    }
    if (open && QTY_KINDS.has(e.kind) && splitsAt(d, open, e.signature)) {
      const splitFrom: PositionAcc = open;
      close(splitFrom, e.blockTime, "closed");
      open = openAt(e);
      if (open !== splitFrom) open.flags.split_from = splitFrom.key;
    }
    // Dust left after a close (or a write-off) stays with the position that bought it.
    const prev = positions.at(-1);
    const dustHolder = !open && prev && prev.qty > 0n ? prev : null;

    switch (e.kind) {
      case "BUY": {
        open ??= openAt(e);
        applyBuy(open, e);
        break;
      }
      case "SELL": {
        if (dustHolder) {
          applySell(dustHolder, e);
          dustHolder.flags.sold_after_close = true;
          break;
        }
        if (!open) {
          open = openAt(e);
          // No known buy (e.g. before the history start): the sale is gain on a zero cost basis.
          if (open.buyCount === 0) open.flags.zero_cost_basis = true;
        }
        applySell(open, e);
        closeIfDust(open, e, "closed");
        break;
      }
      case "TOKEN_IN": {
        if (open) applyTokenIn(open, e);
        else addToStock(stock, e);
        break;
      }
      case "TOKEN_OUT": {
        if (open) {
          applyTokenOut(open, e);
          closeIfDust(open, e, "transferred");
        } else if (dustHolder) applyTokenOut(dustHolder, e);
        else takeFromStock(stock, e);
        break;
      }
      case "FAILED_SWAP": {
        if (open) attachFailed(open, e);
        else pendingFailed.push(e);
        break;
      }
      default:
        // RENT_RECLAIM carries only rent (linked afterwards); SOL movements are not part of a position.
        break;
    }
  }
  const finalWriteOff = open && dueWriteOff(d, open, null);
  if (open && finalWriteOff) close(open, finalWriteOff, "written_off");
  orphans.push(...pendingFailed);
  return positions;
}

function keyFor(walletId: string, e: EngineEvent, keys: ReadonlySet<string>): string {
  const key = `${walletId}:${e.mint}:${e.signature}`;
  return keys.has(key) ? `${key}:${e.eventIndex}` : key;
}

function addFill(acc: PositionAcc, e: EngineEvent, qty: bigint): void {
  addFees(acc, e);
  acc.decimals ??= e.tokenDecimals;
  acc.lastFill = { sol: absBig(e.swapSol), qty };
  acc.events.push(e);
  link(acc, e, "fill");
}

function applyBuy(acc: PositionAcc, e: EngineEvent): void {
  const q = e.tokenAmountRaw ?? 0n;
  const cost = absBig(e.swapSol);
  acc.qty += q;
  acc.basis += cost;
  acc.qtyBought += q;
  acc.solIn += cost;
  acc.buyCount += 1;
  acc.peakQty = maxBig(acc.peakQty, acc.qty);
  acc.peakCapital = maxBig(acc.peakCapital, acc.basis);
  addFill(acc, e, q);
}

function applySell(acc: PositionAcc, e: EngineEvent): void {
  const q = e.tokenAmountRaw ?? 0n;
  // Part of what is sold was received at zero cost (a transfer in), so its proceeds are pure gain.
  if (acc.flags.zero_cost_in !== undefined) acc.flags.zero_cost_sale = true;
  acc.realised += e.swapSol - removeAtCost(acc, q);
  acc.qtySold += q;
  acc.solOut += e.swapSol;
  acc.sellCount += 1;
  addFill(acc, e, q);
}

function attachFailed(acc: PositionAcc, e: EngineEvent): void {
  acc.failedCount += 1;
  acc.feeFailed += eventFee(e);
  link(acc, e, "failed");
}

/** Closes the position at `at`, writing any remaining basis off into realised P&L. */
function close(acc: PositionAcc, at: Date, status: PositionStatus): void {
  acc.writtenOff = acc.basis;
  acc.closeQty = acc.qty;
  if (acc.basis > 0n) {
    acc.realised -= acc.basis;
    acc.flags[status === "written_off" ? "written_off_basis" : "dust_written_off"] = acc.basis.toString();
    acc.basis = 0n;
  }
  acc.status = status;
  acc.closedAt = maxDate(at, acc.openEvent.blockTime);
}

const maxDate = (a: Date, b: Date): Date => (a > b ? a : b);
