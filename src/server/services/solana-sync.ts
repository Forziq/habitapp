// The Solana wallet's sync (§10): transactions from Helius, parsed into events, built into positions.
// Only a public address is ever used. A sync runs in the background, page by page; every page is saved
// whole, with the place to go on from, so one that stops halfway is picked up by the next.
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { solanaEvents, solanaPositionEvents, solanaPositions, solanaRates, solanaSyncRuns, solanaTokens, solanaTransactions, solanaWallets, type SolanaWallet } from "@/db/schema";
import { dublinInstant, dublinParts } from "@/lib/day";
import { isWalletAddress } from "@/lib/solana/address";
import { HeliusProvider } from "@/lib/solana/helius/client";
import { PARSER_VERSION, parseTransaction, type ParsedEvent, type ParseStatus } from "@/lib/solana/parser";
import { SolanaProviderError, type TrimmedTx, type WalletDataProvider } from "@/lib/solana/provider";
import { MINUTE_MS, nearestCandle, planWindows, RATE_SETTLED_MS } from "@/lib/solana/rates";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";
import { CoinbaseRates, MAX_CANDLES, type RateProvider } from "@/server/sol-rates";
import { invalid, parseInput, ServiceError } from "./errors";
import { attachBackup } from "./solana-attach";
import { rebuildPositions, restoreVoided, tokenText, walletMints, withoutPosition } from "./solana-positions";
import { requirePastDay } from "./trading-shared";
import { calendarDate } from "./validation";

const PAGE_SIZE = 100;
/** An update starts a little before the newest transaction, in case one arrived late. Known ones are skipped. */
const OVERLAP_SECONDS = 60;
/** Tokens looked up again per sync because their name or age was missing. */
const TOKEN_RETRIES = 100;
const RATE_PAUSE_MS = 150;
/** The daily sync, in Irish time. */
export const DAILY_SYNC_TIME = "07:00";

export type SyncDeps = { provider: WalletDataProvider; rates: RateProvider; now: () => Date; pause: (ms: number) => Promise<void> };

/** Null while the server has no Helius key: then nothing is ever fetched. */
function liveDeps(): SyncDeps | null {
  const apiKey = env.heliusKey;
  if (!apiKey) return null;
  return { provider: new HeliusProvider({ apiKey, url: env.heliusUrl }), rates: new CoinbaseRates(), now: () => new Date(), pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
}

type Running = { walletId: string; progress: number };
// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { solanaSync?: Running | null };

// The wallet --------------------------------------------------------------------------------------

export function activeWallet(): SolanaWallet | null {
  return getDb().select().from(solanaWallets).orderBy(desc(solanaWallets.activatedAt)).limit(1).get() ?? null;
}

function requireWallet(): SolanaWallet {
  const wallet = activeWallet();
  if (!wallet) throw invalid("Add your wallet's address first, in Settings.");
  return wallet;
}

export function requireIdle(): void {
  if (shared.solanaSync) throw new ServiceError("conflict", "A sync is running. Try again when it's done.");
}

export const walletInput = z.strictObject({
  address: z.string().trim().refine(isWalletAddress, "That isn't a wallet address. Paste the public address, never a secret key or a seed phrase."),
  from: calendarDate.nullable().describe("The first day to bring in. Null: everything."),
});

/** Sets the wallet that is shown and synced. Another wallet's trades stay in the journal. */
export function saveWallet(input: z.input<typeof walletInput>): void {
  const { address, from } = parseInput(walletInput, input);
  requireIdle();
  const historyStart = from === null ? null : dublinInstant(requirePastDay(from), "00:00");
  const db = getDb();
  const known = db.select().from(solanaWallets).where(eq(solanaWallets.address, address)).get();
  const activatedAt = new Date();
  if (!known) {
    db.insert(solanaWallets).values({ id: randomUUID(), address, historyStart, activatedAt }).run();
    return;
  }
  const startOf = (date: Date | null) => date?.getTime() ?? -Infinity;
  const started = !!db.select({ signature: solanaTransactions.signature }).from(solanaTransactions).where(eq(solanaTransactions.walletId, known.id)).limit(1).get();
  if (started && startOf(historyStart) > startOf(known.historyStart)) throw invalid("Earlier transactions are in the journal already. Pick that day or one before it.");
  // From an earlier day, the history is read again from there. What's in the journal already is skipped.
  const again = startOf(historyStart) < startOf(known.historyStart);
  db.update(solanaWallets)
    .set({ activatedAt, historyStart, ...(again && { backfillComplete: false, backfillCursor: null }) })
    .where(eq(solanaWallets.id, known.id))
    .run();
}

// One page ------------------------------------------------------------------------------------------

type Parsed = { tx: TrimmedTx; status: ParseStatus; error: string | null; events: ParsedEvent[] };

function parse(tx: TrimmedTx, address: string): Parsed {
  if (tx.blockTime === null) return { tx, status: "failed", error: "no block time", events: [] };
  return { tx, ...parseTransaction(tx, address) };
}

function saveEvents(walletId: string, { tx, events }: Parsed): void {
  const db = getDb();
  for (const event of events) {
    const values = { ...event, walletId, blockTime: new Date(tx.blockTime! * 1000) };
    // Parsed again: the event keeps its id, because corrections name it.
    db.insert(solanaEvents).values(values).onConflictDoUpdate({ target: [solanaEvents.walletId, solanaEvents.signature, solanaEvents.eventIndex], set: values }).run();
  }
}

type TokenRow = typeof solanaTokens.$inferInsert;

/** Names and ages of tokens. One that can't be looked up now is asked for again by a later sync. */
async function lookUpTokens(provider: WalletDataProvider, mints: string[]): Promise<TokenRow[]> {
  if (mints.length === 0) return [];
  const rows = new Map<string, TokenRow>(mints.map((mint) => [mint, { mint }]));
  try {
    const metadataFetchedAt = new Date();
    for (const { mint, symbol, name, decimals, supply } of await provider.getTokenMetadata(mints)) {
      if (rows.has(mint)) rows.set(mint, { mint, symbol: tokenText(symbol), name: tokenText(name), decimals, supplyRaw: supply !== null && /^\d+$/.test(supply) ? BigInt(supply) : null, metadataFetchedAt });
    }
    for (const row of rows.values()) {
      const seconds = await provider.getMintCreationTime(row.mint);
      if (seconds !== null) row.chainCreatedAt = new Date(seconds * 1000);
    }
  } catch (error) {
    if (!(error instanceof SolanaProviderError)) throw error;
  }
  return [...rows.values()];
}

function saveTokens(rows: TokenRow[]): void {
  for (const { mint, ...found } of rows) {
    // Only what was found this time: a failed look-up must not wipe what's known.
    const set = Object.fromEntries(Object.entries(found).filter(([, value]) => value !== null && value !== undefined));
    const insert = getDb().insert(solanaTokens).values({ mint, ...found });
    if (Object.keys(set).length > 0) insert.onConflictDoUpdate({ target: solanaTokens.mint, set }).run();
    else insert.onConflictDoNothing().run();
  }
}

function unknownMints(mints: string[]): string[] {
  if (mints.length === 0) return [];
  const known = new Set(getDb().select({ mint: solanaTokens.mint }).from(solanaTokens).where(inArray(solanaTokens.mint, mints)).all().map((row) => row.mint));
  return mints.filter((mint) => !known.has(mint));
}

const mintsOf = (parsed: Parsed[]): string[] => [...new Set(parsed.flatMap(({ events }) => events.flatMap((event) => (event.mint ? [event.mint] : []))))];

/** Fetches one page and saves everything that follows from it in one go. Returns where to go on, or null at the end. */
async function syncPage(deps: SyncDeps, wallet: SolanaWallet, runId: number, cursor: string | null): Promise<{ next: string | null; from: number | null; upTo: number | null }> {
  const backfill = !wallet.backfillComplete;
  const start = backfill ? wallet.historyStart : wallet.newestBlockTime;
  const { txs, nextCursor } = await deps.provider.fetchTransactionsPage({
    address: wallet.address,
    order: "asc",
    limit: PAGE_SIZE,
    ...(cursor && { cursor }),
    ...(start && { fromBlockTime: Math.floor(start.getTime() / 1000) - (backfill ? 0 : OVERLAP_SECONDS) }),
  });

  const db = getDb();
  const signatures = txs.map((tx) => tx.signature);
  const known = new Set(
    signatures.length === 0
      ? []
      : db.select({ signature: solanaTransactions.signature }).from(solanaTransactions).where(and(eq(solanaTransactions.walletId, wallet.id), inArray(solanaTransactions.signature, signatures))).all().map((row) => row.signature),
  );
  const parsed = txs.filter((tx) => !known.has(tx.signature)).map((tx) => parse(tx, wallet.address));
  const mints = mintsOf(parsed);
  const tokens = await lookUpTokens(deps.provider, unknownMints(mints));

  const times = txs.flatMap((tx) => (tx.blockTime === null ? [] : [tx.blockTime * 1000]));
  const upTo = times.length === 0 ? null : Math.max(...times);
  db.transaction(() => {
    for (const one of parsed) {
      db.insert(solanaTransactions)
        .values({
          walletId: wallet.id,
          signature: one.tx.signature,
          slot: one.tx.slot,
          blockTime: one.tx.blockTime === null ? null : new Date(one.tx.blockTime * 1000),
          payload: one.tx,
          parseStatus: one.status,
          parseError: one.error,
          parserVersion: PARSER_VERSION,
          fetchedAt: deps.now(),
        })
        .run();
      saveEvents(wallet.id, one);
    }
    saveTokens(tokens);
    const added = rebuildPositions(wallet, mints, { review: !backfill });
    // The last page of an update can be empty, and then there is nothing to note down.
    if (backfill || upTo !== null) {
      db.update(solanaWallets)
        .set({
          ...(backfill && { backfillCursor: nextCursor, backfillComplete: nextCursor === null }),
          ...(upTo !== null && { newestBlockTime: sql`max(coalesce(${solanaWallets.newestBlockTime}, 0), ${upTo})` }),
        })
        .where(eq(solanaWallets.id, wallet.id))
        .run();
    }
    db.update(solanaSyncRuns)
      .set({ pages: sql`${solanaSyncRuns.pages} + 1`, fetched: sql`${solanaSyncRuns.fetched} + ${txs.length}`, inserted: sql`${solanaSyncRuns.inserted} + ${parsed.length}`, added: sql`${solanaSyncRuns.added} + ${added}` })
      .where(eq(solanaSyncRuns.id, runId))
      .run();
  });
  return { next: nextCursor, from: times.length === 0 ? null : Math.min(...times), upTo };
}

/** Asks again for tokens whose name or age is missing, and builds their positions again with it. */
async function completeTokens(deps: SyncDeps, wallet: SolanaWallet): Promise<void> {
  const missing = getDb()
    .select({ mint: solanaTokens.mint })
    .from(solanaTokens)
    .where(or(isNull(solanaTokens.metadataFetchedAt), isNull(solanaTokens.chainCreatedAt)))
    .limit(TOKEN_RETRIES)
    .all()
    .map((row) => row.mint);
  const tokens = await lookUpTokens(deps.provider, missing);
  const found = tokens.filter((token) => token.metadataFetchedAt || token.chainCreatedAt);
  getDb().transaction(() => {
    saveTokens(found);
    rebuildPositions(wallet, found.map((token) => token.mint), { review: false });
  });
}

// Euro rates ------------------------------------------------------------------------------------------

/** Fetches the SOL price of every minute with a trade in it that doesn't have one. Stops quietly when Coinbase does. */
async function fillRates({ rates, now, pause }: SyncDeps): Promise<void> {
  const db = getDb();
  const minute = sql<number>`(${solanaEvents.blockTime} / ${sql.raw(String(MINUTE_MS))}) * ${sql.raw(String(MINUTE_MS))}`;
  const missing = db
    .selectDistinct({ minute })
    .from(solanaEvents)
    .innerJoin(solanaPositionEvents, eq(solanaPositionEvents.eventId, solanaEvents.id))
    .leftJoin(solanaRates, sql`${solanaRates.minute} = ${minute}`)
    .where(isNull(solanaRates.minute))
    .orderBy(asc(minute))
    .all()
    .map((row) => new Date(row.minute));
  const windows = planWindows(missing, MAX_CANDLES);
  for (const [index, window] of windows.entries()) {
    if (index > 0) await pause(RATE_PAUSE_MS);
    let candles;
    try {
      candles = await rates.candles(window.from, window.to);
    } catch (error) {
      console.warn("[solana] SOL prices stopped short; the next sync goes on", error instanceof Error ? error.message : "");
      return;
    }
    const rows = window.minutes.flatMap((at) => {
      const rate = nearestCandle(candles, at)?.close ?? null;
      // A recent minute without a candle may still get one.
      if (rate === null && now().getTime() - at.getTime() < RATE_SETTLED_MS) return [];
      return [{ minute: at, rate, fetchedAt: now() }];
    });
    if (rows.length > 0) db.insert(solanaRates).values(rows).onConflictDoNothing().run();
  }
}

// A whole sync ----------------------------------------------------------------------------------------

/** Runs to the end. Never throws: what went wrong is kept on the wallet and shown. */
async function run(deps: SyncDeps, wallet: SolanaWallet, running: Running): Promise<void> {
  const db = getDb();
  const startedAt = deps.now();
  db.update(solanaSyncRuns).set({ status: "failed", finishedAt: startedAt, error: "The server stopped." }).where(eq(solanaSyncRuns.status, "running")).run();
  const { id: runId } = db.insert(solanaSyncRuns).values({ walletId: wallet.id, kind: wallet.backfillComplete ? "incremental" : "backfill", startedAt }).returning({ id: solanaSyncRuns.id }).get();
  try {
    let cursor = wallet.backfillComplete ? null : wallet.backfillCursor;
    let first = (wallet.backfillComplete ? wallet.newestBlockTime : wallet.historyStart)?.getTime() ?? null;
    do {
      const page = await syncPage(deps, wallet, runId, cursor);
      first ??= page.from;
      if (first !== null && page.upTo !== null) running.progress = Math.min(Math.max((page.upTo - first) / Math.max(startedAt.getTime() - first, 1), 0), 0.99);
      cursor = page.next;
    } while (cursor !== null);
    await completeTokens(deps, wallet);
    attachBackup();
    await fillRates(deps);
    db.update(solanaSyncRuns).set({ status: "ok", finishedAt: deps.now() }).where(eq(solanaSyncRuns.id, runId)).run();
    db.update(solanaWallets).set({ lastSuccessAt: deps.now(), lastError: null }).where(eq(solanaWallets.id, wallet.id)).run();
  } catch (error) {
    if (!(error instanceof SolanaProviderError)) reportError("[solana] sync failed", error);
    const message = error instanceof SolanaProviderError ? error.message : "Something went wrong while saving.";
    db.update(solanaSyncRuns).set({ status: "failed", finishedAt: deps.now(), error: message }).where(eq(solanaSyncRuns.id, runId)).run();
    db.update(solanaWallets).set({ lastError: message }).where(eq(solanaWallets.id, wallet.id)).run();
  }
}

/** Starts a sync, or joins the one that is running. The promise ends with the sync; pages don't wait for it. */
export function startSync(deps: SyncDeps | null = liveDeps()): Promise<void> {
  const wallet = requireWallet();
  if (!deps) throw invalid("The server has no Helius key yet, so it can't sync.");
  if (shared.solanaSync) return Promise.resolve();
  const running: Running = { walletId: wallet.id, progress: 0 };
  shared.solanaSync = running;
  return run(deps, wallet, running)
    .catch((error) => reportError("[solana] sync couldn't start", error))
    .finally(() => {
      shared.solanaSync = null;
    });
}

/** The scheduler's part: once a day, from 07:00 Irish time. A server that was off then catches up. */
export function startDailySync(now = new Date(), deps: SyncDeps | null = liveDeps()): Promise<void> | null {
  const wallet = activeWallet();
  if (!deps || !wallet || shared.solanaSync) return null;
  const due = dublinInstant(dublinParts(now).date, DAILY_SYNC_TIME);
  if (now < due) return null;
  const done = getDb().select({ id: solanaSyncRuns.id }).from(solanaSyncRuns).where(and(eq(solanaSyncRuns.walletId, wallet.id), gte(solanaSyncRuns.startedAt, due))).limit(1).get();
  return done ? null : startSync(deps);
}

/**
 * Builds every position again from the stored transactions, reading any that an older parser read or
 * couldn't. Nothing is fetched, and nothing of Egor's changes. Returns the number of positions.
 */
export function rebuildAll(): number {
  requireIdle();
  const wallet = requireWallet();
  const db = getDb();
  return db.transaction(() => {
    const mints = new Set(walletMints(wallet.id));
    const outdated = db
      .select({ payload: solanaTransactions.payload })
      .from(solanaTransactions)
      .where(and(eq(solanaTransactions.walletId, wallet.id), or(lt(solanaTransactions.parserVersion, PARSER_VERSION), eq(solanaTransactions.parseStatus, "failed"))))
      .all();
    for (const { payload } of outdated) {
      const one = parse(payload, wallet.address);
      const leftOver = db
        .select({ id: solanaEvents.id })
        .from(solanaEvents)
        .where(and(eq(solanaEvents.walletId, wallet.id), eq(solanaEvents.signature, payload.signature), gte(solanaEvents.eventIndex, one.events.length)))
        .all()
        .map((row) => row.id);
      if (leftOver.length > 0) {
        db.delete(solanaPositionEvents).where(inArray(solanaPositionEvents.eventId, leftOver)).run();
        db.delete(solanaEvents).where(inArray(solanaEvents.id, leftOver)).run();
      }
      saveEvents(wallet.id, one);
      db.update(solanaTransactions)
        .set({ parseStatus: one.status, parseError: one.error, parserVersion: PARSER_VERSION })
        .where(and(eq(solanaTransactions.walletId, wallet.id), eq(solanaTransactions.signature, payload.signature)))
        .run();
      for (const mint of mintsOf([one])) mints.add(mint);
    }
    rebuildPositions(wallet, [...mints], { review: false });
    return db.select({ n: count() }).from(solanaPositions).where(eq(solanaPositions.walletId, wallet.id)).get()!.n;
  });
}

/** Puts back the trades Egor removed. Returns how many. */
export function restoreRemoved(): number {
  requireIdle();
  return restoreVoided(requireWallet());
}

// Status ----------------------------------------------------------------------------------------------

export type SolanaStatus = {
  /** The server can fetch: it has a Helius key. */
  ready: boolean;
  wallet: { address: string; from: string | null; imported: boolean } | null;
  /** 0 to 1 while a sync runs, else null. */
  progress: number | null;
  lastSyncAt: string | null;
  lastError: string | null;
  /** The latest sync that ended, and how many trades it brought. */
  lastRun: { id: number; ok: boolean; added: number } | null;
  counts: {
    transactions: number;
    positions: number;
    /** Transactions the parser couldn't read, and swaps it doesn't cover. Neither is in the journal. */
    unreadable: number;
    unsupported: number;
    /** Trades Egor removed, and trades with notes that no longer have a position. */
    removed: number;
    orphaned: number;
  };
};

export function solanaStatus(): SolanaStatus {
  const ready = env.heliusKey !== null;
  const wallet = activeWallet();
  if (!wallet) return { ready, wallet: null, progress: null, lastSyncAt: null, lastError: null, lastRun: null, counts: { transactions: 0, positions: 0, unreadable: 0, unsupported: 0, removed: 0, orphaned: 0 } };
  const db = getDb();
  const parsed = new Map(db.select({ status: solanaTransactions.parseStatus, n: count() }).from(solanaTransactions).where(eq(solanaTransactions.walletId, wallet.id)).groupBy(solanaTransactions.parseStatus).all().map((row) => [row.status, row.n]));
  const running = shared.solanaSync;
  const lastRun = db.select().from(solanaSyncRuns).where(and(eq(solanaSyncRuns.walletId, wallet.id), ne(solanaSyncRuns.status, "running"))).orderBy(desc(solanaSyncRuns.id)).limit(1).get();
  return {
    ready,
    wallet: { address: wallet.address, from: wallet.historyStart ? dublinParts(wallet.historyStart).date : null, imported: wallet.backfillComplete },
    progress: running?.walletId === wallet.id ? running.progress : null,
    lastSyncAt: wallet.lastSuccessAt?.toISOString() ?? null,
    lastError: wallet.lastError,
    lastRun: lastRun ? { id: lastRun.id, ok: lastRun.status === "ok", added: lastRun.added } : null,
    counts: {
      transactions: [...parsed.values()].reduce((sum, n) => sum + n, 0),
      positions: db.select({ n: count() }).from(solanaPositions).where(eq(solanaPositions.walletId, wallet.id)).get()!.n,
      unreadable: parsed.get("failed") ?? 0,
      unsupported: parsed.get("unsupported") ?? 0,
      ...withoutPosition(wallet.id),
    },
  };
}
