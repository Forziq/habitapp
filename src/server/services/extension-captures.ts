// What the Chrome extension saw at each buy. A capture belongs to the position with a buy right after the
// click; that is worked out again on every rebuild, so merges, splits and removed trades need nothing special.
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { setups, solanaCaptures, solanaEvents, solanaPasses, solanaPositionEvents, solanaPositions, tradeScreenshots, trades, type SolanaCapture } from "@/db/schema";
import { positionOfCapture, recapIsNewer, type Capture, type LinkCandidate, type Pass } from "@/lib/extension/captures";
import { solToLamports } from "@/lib/solana/decimal";
import { notFound } from "./errors";
import { idByName, type NewImage } from "./trading-shared";

const SHOT_NOTE = "Taken by the extension at the buy";

/** Each position of these tokens with the times it bought. */
function candidates(walletId: string, mints: string[]): Map<string, LinkCandidate[]> {
  const rows = getDb()
    .select({ positionKey: solanaPositions.positionKey, mint: solanaPositions.mint, at: solanaEvents.blockTime })
    .from(solanaPositions)
    .innerJoin(solanaPositionEvents, and(eq(solanaPositionEvents.positionKey, solanaPositions.positionKey), eq(solanaPositionEvents.role, "fill")))
    .innerJoin(solanaEvents, and(eq(solanaEvents.id, solanaPositionEvents.eventId), eq(solanaEvents.kind, "BUY")))
    .where(and(eq(solanaPositions.walletId, walletId), inArray(solanaPositions.mint, mints)))
    .all();
  const found = new Map<string, Map<string, Date[]>>();
  for (const { positionKey, mint, at } of rows) {
    const positions = found.get(mint) ?? new Map<string, Date[]>();
    positions.set(positionKey, [...(positions.get(positionKey) ?? []), at]);
    found.set(mint, positions);
  }
  return new Map([...found].map(([mint, positions]) => [mint, [...positions].map(([positionKey, buys]) => ({ positionKey, buys }))]));
}

const tradeOf = (positionKey: string | null) =>
  positionKey === null ? undefined : getDb().select({ id: trades.id }).from(trades).where(eq(trades.positionKey, positionKey)).get();

/** Puts the capture's screenshot on its trade, or takes it off when it has none. */
function placeShot({ positionKey, shotKey, shotWidth, shotHeight }: Pick<SolanaCapture, "positionKey" | "shotKey" | "shotWidth" | "shotHeight">): void {
  if (!shotKey) return;
  const tradeId = tradeOf(positionKey)?.id;
  const db = getDb();
  if (tradeId === undefined) {
    db.delete(tradeScreenshots).where(eq(tradeScreenshots.key, shotKey)).run();
    return;
  }
  db.insert(tradeScreenshots)
    .values({ tradeId, key: shotKey, width: shotWidth!, height: shotHeight!, note: SHOT_NOTE })
    .onConflictDoUpdate({ target: tradeScreenshots.key, set: { tradeId } })
    .run();
}

/** Matches the captures of these tokens to the positions there are now. Part of every rebuild. */
export function linkCaptures(walletId: string, mints: readonly string[]): void {
  if (mints.length === 0) return;
  const db = getDb();
  const captures = db.select().from(solanaCaptures).where(and(eq(solanaCaptures.walletId, walletId), inArray(solanaCaptures.mint, [...mints]))).all();
  if (captures.length === 0) return;
  const positions = candidates(walletId, [...new Set(captures.map((capture) => capture.mint))]);
  for (const capture of captures) {
    const positionKey = positionOfCapture(capture.capturedAt, positions.get(capture.mint) ?? []);
    if (positionKey === capture.positionKey) continue;
    db.update(solanaCaptures).set({ positionKey }).where(eq(solanaCaptures.id, capture.id)).run();
    placeShot({ ...capture, positionKey });
    // The strategy picked in the extension is the trade's setup, if there's a setup of that name and the trade has none.
    const trade = tradeOf(positionKey);
    const setupId = capture.strategy && idByName(setups, capture.strategy);
    if (trade && setupId) db.update(trades).set({ setupId }).where(and(eq(trades.id, trade.id), isNull(trades.setupId))).run();
  }
}

/**
 * Stores captures once each. One that is here already only takes a better recap. Returns every id of the
 * batch that is stored now, and how many of them are new.
 */
export function storeCaptures(walletId: string, captures: Capture[]): { accepted: string[]; added: number } {
  const db = getDb();
  return db.transaction(() => {
    let added = 0;
    for (const { clientCaptureId: clientId, mint, capturedAt, source, strategy, decisionMs, typedAmountSol, stats, ignoredWarnings, matchedPost, recap, path } of captures) {
      const story = { recap: recap ?? null, pricePath: path ?? null };
      const { changes } = db
        .insert(solanaCaptures)
        .values({
          walletId,
          clientId,
          mint,
          capturedAt: new Date(capturedAt),
          source,
          strategy,
          decisionMs,
          typedAmount: typedAmountSol === null ? null : solToLamports(String(typedAmountSol)),
          stats,
          ignoredWarnings,
          matchedPost,
          ...story,
        })
        .onConflictDoNothing()
        .run();
      added += changes;
      if (changes > 0 || !recap) continue;
      const stored = db.select({ recap: solanaCaptures.recap }).from(solanaCaptures).where(eq(solanaCaptures.clientId, clientId)).get();
      if (recapIsNewer(stored?.recap, recap)) db.update(solanaCaptures).set(story).where(eq(solanaCaptures.clientId, clientId)).run();
    }
    linkCaptures(walletId, [...new Set(captures.map((capture) => capture.mint))]);
    return { accepted: [...new Set(captures.map((capture) => capture.clientCaptureId))], added };
  });
}

export function storePasses(passes: Pass[]): { accepted: string[]; added: number } {
  const rows = passes.map(({ clientPassId, mint, passedAt, strategy, stats }) => ({ clientId: clientPassId, mint, passedAt: new Date(passedAt), strategy, stats }));
  const { changes } = getDb().insert(solanaPasses).values(rows).onConflictDoNothing().run();
  return { accepted: [...new Set(rows.map((row) => row.clientId))], added: changes };
}

export function captureIdOf(clientId: string): number | null {
  return getDb().select({ id: solanaCaptures.id }).from(solanaCaptures).where(eq(solanaCaptures.clientId, clientId)).get()?.id ?? null;
}

/** Gives a capture its screenshot. Returns the key of the one it replaces, whose images can go. */
export function setCaptureShot(captureId: number, image: NewImage): string | null {
  const db = getDb();
  return db.transaction(() => {
    const capture = db.select().from(solanaCaptures).where(eq(solanaCaptures.id, captureId)).get();
    if (!capture) throw notFound("Unknown capture.");
    if (capture.shotKey) db.delete(tradeScreenshots).where(eq(tradeScreenshots.key, capture.shotKey)).run();
    const shot = { shotKey: image.key, shotWidth: image.width, shotHeight: image.height };
    db.update(solanaCaptures).set(shot).where(eq(solanaCaptures.id, captureId)).run();
    placeShot({ ...capture, ...shot });
    return capture.shotKey;
  });
}

/** Egor deleted the image from the trade: a rebuild mustn't look for it. */
export function forgetShot(key: string): void {
  getDb().update(solanaCaptures).set({ shotKey: null, shotWidth: null, shotHeight: null }).where(eq(solanaCaptures.shotKey, key)).run();
}
