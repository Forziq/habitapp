// The move from the old Solana journal (§10): its backup, its screenshots, and whether everything is here.
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { emotions, ruleResults, setups, solanaCounterparties, solanaImports, solanaPeriodReviews, solanaReflections, solanaTransactions, solanaWallets, tradeTagLinks, tradeTags, trades, tradingDays, tradingRules, type SolanaImport } from "@/db/schema";
import { shortAddress } from "@/lib/solana/address";
import { BackupError, dailyComment, oldCoachReview, readBackup, ruleDescription, withWalletIds, type BackupTables } from "@/lib/solana/backup";
import { compareTrades, FiguresError, readOldTrades, type Comparison } from "@/lib/solana/parity";
import { env } from "@/server/env";
import { uploadUrl } from "@/server/media-links";
import { invalid, notFound, ServiceError } from "./errors";
import { setSessionGap } from "./extension";
import { attachBackup, backupRow, claimId } from "./solana-attach";
import { positionFigures } from "./solana-positions";
import { activeWallet, requireIdle } from "./solana-sync";
import { idByName } from "./trading-shared";

/** Reads a file Egor chose. What is wrong with it is said in words he can act on. */
function read<T>(from: () => T): T {
  try {
    return from();
  } catch (error) {
    if (error instanceof BackupError || error instanceof FiguresError) throw invalid(error.message);
    throw error;
  }
}

/** The wallets of the backup. One that is here already keeps its id; its history is read again if the old one began earlier. */
function saveWallets({ wallets, settings: [settings] }: BackupTables): void {
  const db = getDb();
  const active = [...wallets].sort((a, b) => b.activatedAt.localeCompare(a.activatedAt))[0];
  const rules = settings && { breakevenPct: settings.breakevenPct, dustPct: settings.dustPct, dustLamports: BigInt(settings.dustSolLamports) };
  for (const { id, address, historyStart: start, activatedAt } of wallets) {
    const historyStart = start === null ? null : new Date(start);
    const values = { activatedAt: id === active.id ? new Date() : new Date(activatedAt), ...rules };
    const known = db.select().from(solanaWallets).where(eq(solanaWallets.id, id)).get();
    if (!known) {
      db.insert(solanaWallets).values({ id, address, historyStart, ...values }).run();
      continue;
    }
    const began = !!db.select({ signature: solanaTransactions.signature }).from(solanaTransactions).where(eq(solanaTransactions.walletId, id)).limit(1).get();
    const earlier = known.historyStart !== null && (historyStart === null || historyStart < known.historyStart);
    db.update(solanaWallets)
      .set({ ...values, ...((earlier || !began) && { historyStart, backfillComplete: false, backfillCursor: null }) })
      .where(eq(solanaWallets.id, id))
      .run();
  }
}

/** Setups, tags, emotions and rules. One that is here under the same name is used as it is. Returns their ids here by the ids there. */
function saveLists({ strategies, tags, emotions: feelings, rules }: BackupTables): Record<string, number> {
  const db = getDb();
  return Object.fromEntries([
    ...strategies.map(({ id, name, archived }) => [id, idByName(setups, name) ?? db.insert(setups).values({ name, archived, side: "solana" }).returning({ id: setups.id }).get().id]),
    ...tags.map(({ id, name, archived, polarity }) => [id, idByName(tradeTags, name) ?? db.insert(tradeTags).values({ name, archived, polarity, side: "solana" }).returning({ id: tradeTags.id }).get().id]),
    ...feelings.map(({ id, name, archived }) => [id, idByName(emotions, name) ?? db.insert(emotions).values({ name, archived }).returning({ id: emotions.id }).get().id]),
    ...rules.map((rule) => [
      rule.id,
      idByName(tradingRules, rule.name) ??
        db.insert(tradingRules).values({ name: rule.name, archived: rule.archived || !rule.active, description: ruleDescription(rule), side: "solana" }).returning({ id: tradingRules.id }).get().id,
    ]),
  ]);
}

/** Reviews of days, weeks and months. A day wrapped up here already gets the old words under its own. */
function saveReviews({ daily_reviews, ai_daily_reviews, weekly_reviews, monthly_reviews, ai_period_reviews }: BackupTables): void {
  const db = getDb();
  const dayCoach = new Map(ai_daily_reviews.map((review) => [review.day, oldCoachReview(review)]));
  const comments = new Map(daily_reviews.map((review) => [review.day, { comment: dailyComment(review), updatedAt: new Date(review.updatedAt) }]));
  for (const date of new Set([...comments.keys(), ...dayCoach.keys()])) {
    const { comment = "", updatedAt = new Date() } = comments.get(date) ?? {};
    const coach = dayCoach.get(date) ?? null;
    if (!comment && !coach) continue;
    const known = db.select().from(tradingDays).where(and(eq(tradingDays.date, date), eq(tradingDays.side, "solana"))).get();
    if (!known) db.insert(tradingDays).values({ date, side: "solana", comment: comment || null, coach, updatedAt }).run();
    else db.update(tradingDays).set({ comment: [known.comment, comment].filter(Boolean).join("\n\n") || null, coach: known.coach ?? coach, reviewOnly: false }).where(eq(tradingDays.id, known.id)).run();
  }

  const periodCoach = new Map(ai_period_reviews.map((review) => [`${review.kind} ${review.periodStart}`, oldCoachReview(review)]));
  const periods = [...weekly_reviews.map(({ weekStart, ...review }) => ({ kind: "week" as const, start: weekStart, ...review })), ...monthly_reviews.map(({ monthStart, ...review }) => ({ kind: "month" as const, start: monthStart, ...review }))];
  for (const { stats, statsAt, updatedAt, ...review } of periods) {
    const coach = periodCoach.get(`${review.kind} ${review.start}`);
    db.insert(solanaPeriodReviews)
      .values({ ...review, stats: coach ? { ...stats, coach } : stats, statsAt: new Date(statsAt), updatedAt: new Date(updatedAt) })
      .onConflictDoNothing()
      .run();
  }
}

/**
 * Takes the old journal's backup. Its wallets, lists and reviews go in now; what belongs to a trade follows
 * when a sync has built that trade. Once only: a second time would double Egor's words.
 */
export function importBackup(file: string): void {
  requireIdle();
  if (backupRow()) throw new ServiceError("conflict", "The old journal is in already.");
  const given = read(() => readBackup(file));
  if (given.tables.wallets.length === 0) throw invalid("There's no wallet in this backup.");
  const db = getDb();
  db.transaction(() => {
    const addresses = given.tables.wallets.map((wallet) => wallet.address);
    const known = new Map(db.select({ id: solanaWallets.id, address: solanaWallets.address }).from(solanaWallets).where(inArray(solanaWallets.address, addresses)).all().map((wallet) => [wallet.address, wallet.id]));
    const backup = withWalletIds(given, new Map(given.tables.wallets.map(({ id, address }) => [id, known.get(address) ?? id])));
    const { tables } = backup;
    saveWallets(tables);
    db.insert(solanaImports).values({ backup, lists: saveLists(tables) }).run();
    saveReviews(tables);
    for (const { walletId, address, label, kind } of tables.counterparties) db.insert(solanaCounterparties).values({ walletId, address, label, kind }).onConflictDoNothing().run();
    if (tables.settings[0]) setSessionGap(tables.settings[0].sessionGapMinutes);
    attachBackup();
  });
}

/** Takes the old journal's list of trades to compare with, in place of an earlier one. */
export function saveOldFigures(csv: string): void {
  const row = backupRow();
  if (!row) throw invalid("Bring in the old journal's backup first.");
  const figures = read(() => readOldTrades(csv));
  if (figures.length === 0) throw invalid("That list has no trades in it.");
  getDb().update(solanaImports).set({ figures, figuresAt: new Date() }).where(eq(solanaImports.id, row.id)).run();
}

// Is it all here? ----------------------------------------------------------------------------------------

export type Moved = { old: number; here: number };
export type ImportStatus = {
  importedAt: string;
  /** When the backup was made. */
  backupAt: string;
  /** Of the wallet that is shown now. */
  moved: { reflections: Moved; tags: Moved; ruleResults: Moved; corrections: Moved; screenshots: Moved };
  /** Other wallets of the backup whose history hasn't been brought in. Short addresses. */
  otherWallets: string[];
  /** The trades side by side, once the old journal's list is here. */
  comparison: (Comparison & { listAddedAt: string }) | null;
};

/** Looks each of the backup's rows up on its trade: what counts is what is there, not what was put there. */
function movedRows({ backup: { tables }, lists, done, shots }: SolanaImport, walletId: string): ImportStatus["moved"] {
  const db = getDb();
  const placed = new Set(done);
  const tradeIds = new Map(db.select({ id: trades.id, key: trades.positionKey }).from(trades).where(isNotNull(trades.positionKey)).all().map((trade) => [trade.key!, trade.id]));
  const reflected = new Set(db.select({ key: solanaReflections.positionKey }).from(solanaReflections).all().map((row) => row.key));
  const tagged = new Set(db.select().from(tradeTagLinks).all().map((row) => `${row.tradeId} ${row.tagId}`));
  const ruled = new Set(db.select().from(ruleResults).all().map((row) => `${row.tradeId} ${row.ruleId} ${row.result}`));
  const count = <T>(rows: T[], isHere: (row: T) => boolean): Moved => ({ old: rows.length, here: rows.filter(isHere).length });
  const own = <T extends { positionKey: string }>(rows: T[]) => rows.filter((row) => row.positionKey.startsWith(`${walletId}:`));
  return {
    reflections: count(own(tables.reflections), (row) => reflected.has(row.positionKey)),
    tags: count(own(tables.reflection_tags), (row) => tagged.has(`${tradeIds.get(row.positionKey)} ${lists[row.tagId]}`)),
    ruleResults: count(own(tables.rule_results), (row) => ruled.has(`${tradeIds.get(row.positionKey)} ${lists[row.ruleId]} ${row.result}`)),
    corrections: count([...tables.corrections.filter((row) => row.walletId === walletId).map((row) => row.id), ...own(tables.sol_allocations).map(claimId)], (id) => placed.has(id)),
    screenshots: count(own(tables.screenshots), (row) => row.id in shots),
  };
}

export function importStatus(): ImportStatus | null {
  const row = backupRow();
  if (!row) return null;
  const wallet = activeWallet()!;
  const others = row.backup.tables.wallets.filter(({ id }) => id !== wallet.id).map(({ id }) => id);
  const waiting = getDb().select({ address: solanaWallets.address }).from(solanaWallets).where(and(inArray(solanaWallets.id, others), eq(solanaWallets.backfillComplete, false))).all();
  return {
    importedAt: row.createdAt.toISOString(),
    backupAt: row.backup.createdAt,
    moved: movedRows(row, wallet.id),
    otherWallets: waiting.map(({ address }) => shortAddress(address)),
    comparison: row.figures ? { ...compareTrades(row.figures, positionFigures(wallet.id)), listAddedAt: row.figuresAt!.toISOString() } : null,
  };
}

// Screenshots, for the script that copies them -------------------------------------------------------------

export const shotLinksInput = z.strictObject({ limit: z.number().int().min(1).max(50).default(20), skip: z.number().int().min(0).default(0).describe("Pass over this many: the ones that couldn't be copied.") });
export type ShotLinks = {
  /** Every screenshot of the backup, how many are here, and how many have no trade to go on. */
  total: number;
  here: number;
  withoutTrade: number;
  next: { id: string; path: string; bytes: number; url: string }[];
};

/** Where the next screenshots go: a signed link each, valid for about 10 minutes. */
export function shotLinks({ limit, skip }: z.output<typeof shotLinksInput>): ShotLinks {
  const row = backupRow();
  if (!row) throw notFound("The old journal's backup isn't here yet.");
  const all = row.backup.tables.screenshots;
  const missing = all.filter((shot) => !(shot.id in row.shots));
  const keys = [...new Set(missing.map((shot) => shot.positionKey))];
  const known = new Set(keys.length === 0 ? [] : getDb().select({ key: trades.positionKey }).from(trades).where(inArray(trades.positionKey, keys)).all().map((trade) => trade.key));
  const ready = missing.filter((shot) => known.has(shot.positionKey)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    total: all.length,
    here: all.length - missing.length,
    withoutTrade: missing.length - ready.length,
    next: ready.slice(skip, skip + limit).map(({ id, storagePath, bytes }) => ({ id, path: storagePath, bytes, url: new URL(uploadUrl({ kind: "old", shotId: id }), env.appUrl).href })),
  };
}
