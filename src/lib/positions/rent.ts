import type { Directives } from "./corrections";
import { compareEvents, link, type PositionAcc } from "./metrics";
import type { EngineEvent, UnlinkedRent } from "./types";

export const hasRent = (e: EngineEvent): boolean => e.rentPaid > 0n || e.rentRefunded > 0n;

// Pump.fun token accounts are ATAs, so every position of a mint usually shares one address; a null account matches any.
const sameAccount = (a: EngineEvent, b: EngineEvent): boolean =>
  a.tokenAccount === null || b.tokenAccount === null || a.tokenAccount === b.tokenAccount;

/** Creation rent belongs to the first position that used the account at or after it was created. */
function payerOf(own: readonly PositionAcc[], e: EngineEvent): PositionAcc | null {
  return own.find((a) => a.events.some((f) => sameAccount(f, e) && compareEvents(f, e) >= 0)) ?? null;
}

/** A refund belongs to the most recent position opened before it, preferring one that used the closed account. */
function refunderOf(own: readonly PositionAcc[], e: EngineEvent): PositionAcc | null {
  const before = own.filter((a) => compareEvents(a.openEvent, e) <= 0);
  const used = before.findLast((a) => a.events.some((f) => sameAccount(f, e) && compareEvents(f, e) <= 0));
  return used ?? before.at(-1) ?? null;
}

/**
 * Links every rent payment and refund to a position, honouring RENT_LINK and RENT_UNLINK.
 * `accs` must be in opening order. Rent never changes P&L; it is only summed into `rentPaid` / `rentRefunded`.
 * Returns what could not be linked (the Unlinked SOL queue).
 */
export function linkRent(accs: readonly PositionAcc[], rentEvents: readonly EngineEvent[], d: Directives): UnlinkedRent[] {
  const byKey = new Map<string, PositionAcc>();
  const byMint = new Map<string, PositionAcc[]>();
  for (const acc of accs) {
    for (const k of acc.aliases) byKey.set(k, acc);
    byMint.set(acc.mint, [...(byMint.get(acc.mint) ?? []), acc]);
  }

  const unlinked: UnlinkedRent[] = [];
  for (const e of rentEvents) {
    const forced = d.rent.get(e.id);
    const target = forced?.positionKey ? byKey.get(forced.positionKey) : undefined;
    if (forced && (forced.positionKey === null || target)) d.applied.add(forced.correctionId);
    if (forced?.positionKey === null) {
      unlinked.push({ ...queued(e), rentPaid: e.rentPaid, rentRefunded: e.rentRefunded, reason: "unlinked" });
      continue;
    }

    const own = (e.mint && byMint.get(e.mint)) || [];
    const payer = target ?? (e.rentPaid > 0n ? payerOf(own, e) : null);
    const refunder = target ?? (e.rentRefunded > 0n ? refunderOf(own, e) : null);
    if (payer && e.rentPaid > 0n) {
      payer.rentPaid += e.rentPaid;
      link(payer, e, "rent_paid");
    }
    if (refunder && e.rentRefunded > 0n) {
      refunder.rentRefunded += e.rentRefunded;
      link(refunder, e, "rent_refund");
    }
    const paidLeft = payer ? 0n : e.rentPaid;
    const refundLeft = refunder ? 0n : e.rentRefunded;
    if (paidLeft > 0n || refundLeft > 0n) {
      unlinked.push({ ...queued(e), rentPaid: paidLeft, rentRefunded: refundLeft, reason: "no_position" });
    }
  }
  return unlinked;
}

const queued = (e: EngineEvent) => ({ parsedEventId: e.id, mint: e.mint, blockTime: e.blockTime });
