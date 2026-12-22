import { maxBig, minBig } from "@/lib/solana/lamports";
import { addFees, addFlag, link, removeAtCost, type PositionAcc } from "./metrics";
import type { EngineEvent } from "./types";

/** Tokens received while no position of the mint was open. They enter the next position at zero cost. */
export interface Stock {
  qty: bigint;
  events: EngineEvent[];
}

export const emptyStock = (): Stock => ({ qty: 0n, events: [] });

function record(acc: PositionAcc, e: EngineEvent): void {
  addFees(acc, e);
  acc.events.push(e);
  link(acc, e, "fill");
}

/** TOKEN_IN into an open position: the tokens are added at zero cost. */
export function applyTokenIn(acc: PositionAcc, e: EngineEvent): void {
  const q = e.tokenAmountRaw ?? 0n;
  acc.qty += q;
  acc.peakQty = maxBig(acc.peakQty, acc.qty);
  addFlag(acc.flags, "zero_cost_in", q);
  record(acc, e);
}

/** TOKEN_OUT: the tokens leave at average cost with no P&L. The caller closes the position if the rest is dust. */
export function applyTokenOut(acc: PositionAcc, e: EngineEvent): void {
  const q = e.tokenAmountRaw ?? 0n;
  addFlag(acc.flags, "transferred_basis", removeAtCost(acc, q));
  addFlag(acc.flags, "transferred", q);
  record(acc, e);
}

export function addToStock(stock: Stock, e: EngineEvent): void {
  stock.qty += e.tokenAmountRaw ?? 0n;
  stock.events.push(e);
}

/** A transfer out of zero-cost stock just reduces it; the event goes to whichever position takes the stock. */
export function takeFromStock(stock: Stock, e: EngineEvent): void {
  stock.qty -= minBig(stock.qty, e.tokenAmountRaw ?? 0n);
  stock.events.push(e);
}

/** Moves the stock into a newly opened position. */
export function carryStock(acc: PositionAcc, stock: Stock): void {
  if (stock.events.length === 0) return;
  acc.qty += stock.qty;
  acc.peakQty = maxBig(acc.peakQty, acc.qty);
  if (stock.qty > 0n) addFlag(acc.flags, "zero_cost_in", stock.qty);
  for (const e of stock.events) record(acc, e);
}
