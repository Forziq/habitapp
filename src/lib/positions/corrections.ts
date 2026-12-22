import { z } from "zod";
import { minBig, mulDiv } from "@/lib/solana/lamports";
import type { PositionAcc } from "./metrics";
import type { CorrectionType, EngineCorrection, EngineEvent } from "./types";

// Event ids are bigints, so JSON payloads carry them as digit strings (numbers are accepted too).
const eventId = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v));
const key = z.string().min(1);

const payloadSchemas = {
  MERGE: z.object({ keep: key, absorb: key }),
  SPLIT_AT: z.object({ positionKey: key, signature: z.string().min(1) }),
  EXCLUDE_EVENT: z.object({ parsedEventId: eventId }),
  WRITE_OFF: z.object({ positionKey: key, at: z.coerce.date() }),
  RENT_LINK: z.object({ parsedEventId: eventId, positionKey: key }),
  RENT_UNLINK: z.object({ parsedEventId: eventId }),
  VOID: z.object({ positionKey: key }),
} satisfies Record<CorrectionType, z.ZodType>;

/**
 * Corrections compiled into lookups the engine consults while replaying. Positions are named by
 * key, so one replay applies them all. A later correction on the same target replaces an earlier one; `applied`
 * collects the ids that took effect.
 */
export interface Directives {
  excluded: Map<bigint, string>;
  /** Position key → signature at which a new position starts → correction id. */
  splits: Map<string, Map<string, string>>;
  /** Merge pairs, stored under both keys. */
  merges: Map<string, Map<string, string>>;
  writeOffs: Map<string, { at: Date; correctionId: string }>;
  /** Parsed event id → forced owner of its rent (`null` sends it to Unlinked SOL). */
  rent: Map<bigint, { positionKey: string | null; correctionId: string }>;
  /** Position key → correction id; the position is dropped from the output. */
  voids: Map<string, string>;
  applied: Set<string>;
}

function nested(map: Map<string, Map<string, string>>, outer: string, inner: string, id: string): void {
  const m = map.get(outer) ?? new Map<string, string>();
  m.set(inner, id);
  map.set(outer, m);
}

const creationOrder = (corrections: readonly EngineCorrection[]): EngineCorrection[] =>
  [...corrections].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

export function compileCorrections(corrections: readonly EngineCorrection[]): Directives {
  const d: Directives = {
    excluded: new Map(),
    splits: new Map(),
    merges: new Map(),
    writeOffs: new Map(),
    rent: new Map(),
    voids: new Map(),
    applied: new Set(),
  };
  // An invalid payload is ignored, so the correction is reported as skipped.
  for (const c of creationOrder(corrections)) {
    const id = c.id;
    switch (c.type) {
      case "MERGE": {
        const p = payloadSchemas.MERGE.safeParse(c.payload).data;
        if (!p || p.keep === p.absorb) break;
        nested(d.merges, p.keep, p.absorb, id);
        nested(d.merges, p.absorb, p.keep, id);
        break;
      }
      case "SPLIT_AT": {
        const p = payloadSchemas.SPLIT_AT.safeParse(c.payload).data;
        if (p) nested(d.splits, p.positionKey, p.signature, id);
        break;
      }
      case "EXCLUDE_EVENT": {
        const p = payloadSchemas.EXCLUDE_EVENT.safeParse(c.payload).data;
        if (p) d.excluded.set(p.parsedEventId, id);
        break;
      }
      case "WRITE_OFF": {
        const p = payloadSchemas.WRITE_OFF.safeParse(c.payload).data;
        if (p) d.writeOffs.set(p.positionKey, { at: p.at, correctionId: id });
        break;
      }
      case "RENT_LINK": {
        const p = payloadSchemas.RENT_LINK.safeParse(c.payload).data;
        if (p) d.rent.set(p.parsedEventId, { positionKey: p.positionKey, correctionId: id });
        break;
      }
      case "RENT_UNLINK": {
        const p = payloadSchemas.RENT_UNLINK.safeParse(c.payload).data;
        if (p) d.rent.set(p.parsedEventId, { positionKey: null, correctionId: id });
        break;
      }
      case "VOID": {
        const p = payloadSchemas.VOID.safeParse(c.payload).data;
        if (p) d.voids.set(p.positionKey, id);
        break;
      }
    }
  }
  return d;
}

export function isExcluded(d: Directives, e: EngineEvent): boolean {
  const id = d.excluded.get(e.id);
  if (id) d.applied.add(id);
  return id !== undefined;
}

/** First directive stored under any of the position's keys, marked as applied. */
function lookup<T>(acc: PositionAcc, pick: (k: string) => T | undefined, idOf: (v: T) => string, d: Directives) {
  for (const k of acc.aliases) {
    const v = pick(k);
    if (v !== undefined) {
      d.applied.add(idOf(v));
      return v;
    }
  }
  return undefined;
}

export const splitsAt = (d: Directives, acc: PositionAcc, signature: string): boolean =>
  lookup(acc, (k) => d.splits.get(k)?.get(signature), (id) => id, d) !== undefined;

/** The WRITE_OFF time for this position if it is due before `now` (always due when `now` is null). */
export function dueWriteOff(d: Directives, acc: PositionAcc, now: Date | null): Date | null {
  const due = (k: string) => {
    const w = d.writeOffs.get(k);
    return w && (now === null || w.at < now) ? w : undefined;
  };
  return lookup(acc, due, (w) => w.correctionId, d)?.at ?? null;
}

/** True when the position (under any of its keys) is voided. */
export const isVoided = (d: Directives, acc: PositionAcc): boolean => lookup(acc, (k) => d.voids.get(k), (id) => id, d) !== undefined;

/** True when a MERGE joins the position that would get `key` into the closed position `prev`. */
export const mergesInto = (d: Directives, prev: PositionAcc, key: string): boolean =>
  lookup(prev, (k) => d.merges.get(key)?.get(k), (id) => id, d) !== undefined;

/** Undoes `prev`'s close so a merged position continues in it. Basis written off for dust sold since is not restored. */
export function reopen(prev: PositionAcc, mergedKey: string): void {
  const restored = prev.closeQty > 0n ? mulDiv(prev.writtenOff, minBig(prev.qty, prev.closeQty), prev.closeQty) : 0n;
  prev.basis += restored;
  prev.realised += restored;
  const left = prev.writtenOff - restored;
  delete prev.flags.written_off_basis;
  if (left > 0n) prev.flags.dust_written_off = left.toString();
  else delete prev.flags.dust_written_off;
  prev.writtenOff = 0n;
  prev.status = "open";
  prev.closedAt = null;
  prev.aliases.push(mergedKey);
  prev.flags.merged = [...((prev.flags.merged as string[] | undefined) ?? []), mergedKey];
}

export function skippedCorrections(corrections: readonly EngineCorrection[], d: Directives): string[] {
  return creationOrder(corrections)
    .filter((c) => !d.applied.has(c.id))
    .map((c) => c.id);
}

/** Keys of trades with no position after a rebuild. They are counted and kept, never deleted. */
export function findOrphanKeys(tradeKeys: Iterable<string>, positionKeys: Iterable<string>): string[] {
  const live = new Set(positionKeys);
  return [...new Set(tradeKeys)].filter((k) => !live.has(k)).sort();
}
