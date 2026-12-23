// Egor's rows of the old Solana journal, put on the trades they belong to. They name a position, or an event
// on the chain, so each waits in the backup (solana_imports) until a sync has built it. Runs after every sync.
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  ruleResults,
  solanaAllocations,
  solanaCorrections,
  solanaEvents,
  solanaImports,
  solanaReflections,
  solanaWallets,
  tradeComments,
  tradeEmotions,
  tradeScreenshots,
  tradeTagLinks,
  trades,
  type SolanaImport,
} from "@/db/schema";
import { oldCoachReview, type Backup, type BackupTables, type EventRef } from "@/lib/solana/backup";
import { notFound, ServiceError } from "./errors";
import { rebuildPositions, walletMints } from "./solana-positions";
import type { NewImage } from "./trading-shared";

export function backupRow(): SolanaImport | null {
  return getDb().select().from(solanaImports).orderBy(desc(solanaImports.id)).limit(1).get() ?? null;
}

// One trade's notes ----------------------------------------------------------------------------------

/** Everything the backup says about one position. */
type Notes = {
  reflection?: BackupTables["reflections"][number];
  tagIds: string[];
  rules: BackupTables["rule_results"];
  review?: BackupTables["ai_reviews"][number];
};

function notesByKey(tables: BackupTables): Map<string, Notes> {
  const notes = new Map<string, Notes>();
  const of = (key: string): Notes => {
    const one = notes.get(key) ?? { tagIds: [], rules: [] };
    notes.set(key, one);
    return one;
  };
  for (const row of tables.reflections) of(row.positionKey).reflection = row;
  for (const row of tables.reflection_tags) of(row.positionKey).tagIds.push(row.tagId);
  for (const row of tables.rule_results) of(row.positionKey).rules.push(row);
  for (const row of tables.ai_reviews) of(row.positionKey).review = row;
  return notes;
}

/** Fills what is empty on the trade and adds the rest beside it: nothing Egor wrote here is replaced. */
function putNotes(trade: typeof trades.$inferSelect, positionKey: string, { reflection, tagIds, rules, review }: Notes, lists: Record<string, number>): void {
  const db = getDb();
  const coach = trade.coach ?? (review ? oldCoachReview(review) : null);
  const lesson = reflection?.lesson?.trim() || null;
  db.update(trades)
    .set({ coach, setupId: trade.setupId ?? lists[reflection?.strategyId ?? ""] ?? null, lesson: trade.lesson ?? lesson })
    .where(eq(trades.id, trade.id))
    .run();
  for (const tagId of tagIds) db.insert(tradeTagLinks).values({ tradeId: trade.id, tagId: lists[tagId] }).onConflictDoNothing().run();
  for (const { ruleId, result } of rules) db.insert(ruleResults).values({ tradeId: trade.id, ruleId: lists[ruleId], result }).onConflictDoNothing().run();
  if (!reflection) return;
  if (reflection.emotionId) db.insert(tradeEmotions).values({ tradeId: trade.id, emotionId: lists[reflection.emotionId] }).onConflictDoNothing().run();
  const updatedAt = new Date(reflection.updatedAt);
  const words = [reflection.preNotes?.trim() && `Before the trade: ${reflection.preNotes.trim()}`, reflection.notes?.trim(), trade.lesson && lesson && trade.lesson !== lesson && `Lesson in the old journal: ${lesson}`];
  for (const body of words) if (body) db.insert(tradeComments).values({ tradeId: trade.id, body, createdAt: updatedAt }).run();
  const { reviewedAt, grade, confidence, terminal, planned, entryReason, confirmation, invalidation, plannedTargetMc, plannedTargetPct, plannedStopMc, plannedStopPct } = reflection;
  const { wentWell, wentBadly, wouldChange, entryQuality, exitQuality, takeAgain, outcomeDriver } = reflection;
  db.insert(solanaReflections)
    .values({
      positionKey,
      reviewedAt: reviewedAt === null ? null : new Date(reviewedAt),
      ...{ grade, confidence, terminal, planned, entryReason, confirmation, invalidation, plannedTargetMc, plannedTargetPct, plannedStopMc, plannedStopPct },
      ...{ wentWell, wentBadly, wouldChange, entryQuality, exitQuality, takeAgain, outcomeDriver },
      updatedAt,
    })
    .onConflictDoNothing()
    .run();
}

// Everything -------------------------------------------------------------------------------------------

const refText = ({ signature, eventIndex }: EventRef) => `${signature}#${eventIndex}`;
export const claimId = (claim: BackupTables["sol_allocations"][number]) => `${refText(claim.event)}>${claim.positionKey}`;

function eventIds(walletId: string, refs: EventRef[]): Map<string, number> {
  if (refs.length === 0) return new Map();
  const signatures = [...new Set(refs.map((ref) => ref.signature))];
  const rows = getDb().select({ id: solanaEvents.id, signature: solanaEvents.signature, eventIndex: solanaEvents.eventIndex }).from(solanaEvents).where(and(eq(solanaEvents.walletId, walletId), inArray(solanaEvents.signature, signatures))).all();
  return new Map(rows.map((row) => [refText(row), row.id]));
}

/** A correction as it is stored here: its event by its number here. Null while that event isn't in. */
function payloadHere({ payload, event }: BackupTables["corrections"][number], events: Map<string, number>): Record<string, unknown> | null {
  if (!("parsedEventId" in payload)) return payload;
  const id = event && events.get(refText(event));
  return id ? { ...payload, parsedEventId: String(id) } : null;
}

/**
 * Puts what it can in its place, for the wallets whose history is in. The notes go first on the positions as
 * the chain has them, so a trade that a correction then merges or removes keeps its notes if it's put back.
 * What has been placed is never placed again: a correction Egor undoes here stays undone.
 */
export function attachBackup(): void {
  const row = backupRow();
  if (!row) return;
  const db = getDb();
  const { tables }: Backup = row.backup;
  const done = new Set(row.done);
  const notes = notesByKey(tables);
  db.transaction(() => {
    const place = (walletId: string) => {
      for (const [key, one] of notes) {
        if (done.has(key) || !key.startsWith(`${walletId}:`)) continue;
        const trade = db.select().from(trades).where(eq(trades.positionKey, key)).get();
        if (!trade) continue;
        putNotes(trade, key, one, row.lists);
        done.add(key);
      }
    };
    for (const wallet of db.select().from(solanaWallets).where(eq(solanaWallets.backfillComplete, true)).all()) {
      if (!tables.wallets.some(({ id }) => id === wallet.id)) continue;
      place(wallet.id);

      const corrections = tables.corrections.filter((one) => one.walletId === wallet.id && !done.has(one.id));
      const claims = tables.sol_allocations.filter((one) => one.positionKey.startsWith(`${wallet.id}:`) && !done.has(claimId(one)));
      const events = eventIds(wallet.id, [...corrections.flatMap(({ event }) => event ?? []), ...claims.map(({ event }) => event)]);
      let corrected = false;
      for (const one of corrections) {
        const payload = payloadHere(one, events);
        if (!payload) continue;
        db.insert(solanaCorrections).values({ id: one.id, walletId: wallet.id, type: one.type, payload, note: one.note, createdAt: new Date(one.createdAt) }).onConflictDoNothing().run();
        done.add(one.id);
        corrected = true;
      }
      if (corrected) {
        rebuildPositions(wallet, walletMints(wallet.id), { review: false });
        place(wallet.id);
      }
      for (const claim of claims) {
        const eventId = events.get(refText(claim.event));
        if (eventId === undefined) continue;
        db.insert(solanaAllocations).values({ eventId, positionKey: claim.positionKey, amount: BigInt(claim.amount), method: claim.method, createdAt: new Date(claim.createdAt) }).run();
        done.add(claimId(claim));
      }
    }
    if (done.size > row.done.length) db.update(solanaImports).set({ done: [...done] }).where(eq(solanaImports.id, row.id)).run();
  });
}

// Screenshots --------------------------------------------------------------------------------------------

const SHOT_NOTES = { pre_entry: "Before the entry", exit: "At the exit", other: null };

function shotOf(row: SolanaImport | null, shotId: string): BackupTables["screenshots"][number] {
  const shot = row?.backup.tables.screenshots.find((one) => one.id === shotId);
  if (!shot) throw notFound("The old journal has no such screenshot.");
  return shot;
}

/** The trade an old screenshot goes on. Fails before anything is uploaded for one that has none, or is here. */
export function oldShotTrade(shotId: string): { tradeId: number; shot: BackupTables["screenshots"][number] } {
  const row = backupRow();
  const shot = shotOf(row, shotId);
  if (row!.shots[shotId]) throw new ServiceError("conflict", "That screenshot is here already.");
  const trade = getDb().select({ id: trades.id }).from(trades).where(eq(trades.positionKey, shot.positionKey)).get();
  if (!trade) throw notFound("Its trade isn't here yet. Sync the wallet first.");
  return { tradeId: trade.id, shot };
}

export function addOldShot(shotId: string, image: NewImage, checksum: string): void {
  const db = getDb();
  db.transaction(() => {
    const { tradeId, shot } = oldShotTrade(shotId);
    const { id, shots } = backupRow()!;
    db.insert(tradeScreenshots).values({ tradeId, ...image, note: SHOT_NOTES[shot.kind], createdAt: new Date(shot.createdAt) }).run();
    db.update(solanaImports).set({ shots: { ...shots, [shotId]: checksum } }).where(eq(solanaImports.id, id)).run();
  });
}
