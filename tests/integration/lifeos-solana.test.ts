import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, solanaEvents, solanaPositionEvents, solanaPositions, solanaRates, solanaReflections, solanaSyncRuns, solanaTokens, solanaTransactions, solanaWallets, trades } from "@/db/schema";
import { SolanaProviderError } from "@/lib/solana/types";
import { activeWallet, rebuildAll, restoreRemoved, saveWallet, solanaStatus, startDailySync, startSync } from "@/server/services/solana-sync";
import { createTrade, deleteTrade, fillTrade, getTrade, getTradingStats, listTrades, tradingToday, updateTrade } from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";
import { FakeProvider, FakeRates, fakeDeps, fixtureTxs, loadFixture, NOW } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";

const JANUARY = { from: "2026-01-01", to: "2026-01-31", source: "solana" as const };
const http429 = () => new SolanaProviderError("http", "Helius responded 429");

beforeEach(() => {
  delete process.env.HELIUS_API_KEY;
  freshDb();
  saveWallet({ address: WALLET, from: null });
});

/** Everything a second import of the same history must not change. */
function snapshot() {
  const db = getDb();
  const id = activeWallet()!.id;
  return {
    transactions: db.select().from(solanaTransactions).all().length,
    events: db.select().from(solanaEvents).all().length,
    links: db.select().from(solanaPositionEvents).all().length,
    positions: db.select().from(solanaPositions).orderBy(solanaPositions.openedAt).all().map((row) => ({ ...row, walletId: "W", tradeId: 0, positionKey: row.positionKey.replace(id, "W") })),
    trades: db.select().from(trades).orderBy(trades.entryAt).all().map(({ instrument, entryAt, exitAt, entryPrice, exitPrice, size, pnlMinor, feesMinor, deletedAt }) => ({ instrument, entryAt, exitAt, entryPrice, exitPrice, size, pnlMinor, feesMinor, deletedAt })),
  };
}
const closedTrade = () => listTrades(JANUARY).trades.find((trade) => !trade.open)!;

describe("the wallet's address", () => {
  it("takes a public address and nothing that could be a secret", () => {
    const secretKey = "5".repeat(88);
    for (const address of ["", "hello", secretKey, "word ".repeat(12).trim(), WALLET.slice(1, 20)]) expect(() => saveWallet({ address, from: null })).toThrow("never a secret key");
    expect(solanaStatus().wallet).toEqual({ address: WALLET, from: null, imported: false });
  });

  it("can start earlier later on, which reads the history again, but not later", async () => {
    saveWallet({ address: WALLET, from: "2026-01-05" });
    await startSync(fakeDeps(new FakeProvider()));
    expect(solanaStatus().wallet).toMatchObject({ from: "2026-01-05", imported: true });
    expect(() => saveWallet({ address: WALLET, from: "2026-01-06" })).toThrow("in the journal already");
    saveWallet({ address: WALLET, from: "2026-01-04" });
    expect(solanaStatus().wallet).toMatchObject({ from: "2026-01-04", imported: false });
  });

  it("doesn't sync without a key", () => {
    expect(solanaStatus().ready).toBe(false);
    expect(() => startSync()).toThrow("no Helius key");
    expect(startDailySync(NOW)).toBeNull();
  });
});

describe("importing the wallet", () => {
  it("brings in every page and builds the positions the old journal did", async () => {
    const provider = new FakeProvider();
    await startSync(fakeDeps(provider));
    expect(provider.calls).toHaveLength(3);
    const status = solanaStatus();
    expect(status).toMatchObject({ wallet: { imported: true }, progress: null, lastError: null, lastSyncAt: NOW.toISOString(), counts: { transactions: 7, positions: 2, unreadable: 0, unsupported: 0, removed: 0, orphaned: 0 } });

    const [open, closed] = snapshot().positions;
    // Bought for 0.08 SOL, a tenth sold for 0.00912.
    expect(open).toMatchObject({ status: "open", entryVenue: "pumpswap", solIn: 80_000_000n, solOut: 9_120_000n, qtyBoughtRaw: 32_289_992_931n, qtyHeldRaw: 29_060_993_638n, outcome: null });
    // Bought for 0.06, all sold for 0.07125. Fees: 2 × (network + tip) + 1% each way. The failed attempt names no token, so it's on no trade.
    expect(closed).toMatchObject({
      status: "closed",
      entryVenue: "pump_curve",
      solIn: 60_000_000n,
      solOut: 71_250_000n,
      failedCount: 0,
      grossPnl: 11_250_000n,
      feePlatform: 1_312_500n,
      feeTip: 2_000_000n,
      rentPaid: 1_513_840n,
      outcome: "win",
      holdingSeconds: 1200,
      tokenAgeAtEntrySeconds: 9600,
    });
    expect(closed.netPnl).toBe(closed.grossPnl - closed.feesTotal);
  });

  it("is the same whether it ran through or stopped halfway", async () => {
    const provider = new FakeProvider();
    provider.failOn.set(2, http429());
    await startSync(fakeDeps(provider));
    expect(solanaStatus()).toMatchObject({ lastError: "Helius responded 429", lastSyncAt: null, wallet: { imported: false }, counts: { transactions: 3 } });
    await startSync(fakeDeps(provider));
    expect(provider.calls.filter((call) => call.cursor === "3")).toHaveLength(2);
    expect(solanaStatus().lastError).toBeNull();
    const resumed = snapshot();

    freshDb();
    saveWallet({ address: WALLET, from: null });
    await startSync(fakeDeps(new FakeProvider()));
    expect(snapshot()).toEqual(resumed);
  });

  it("changes nothing when the same history comes again", async () => {
    await startSync(fakeDeps(new FakeProvider()));
    const before = snapshot();
    const ids = listTrades(JANUARY).trades.map((trade) => trade.id);
    getDb().update(solanaWallets).set({ backfillComplete: false }).run();
    await startSync(fakeDeps(new FakeProvider()));
    expect(snapshot()).toEqual(before);
    expect(listTrades(JANUARY).trades.map((trade) => trade.id)).toEqual(ids);
    expect(getDb().select().from(solanaSyncRuns).all().at(-1)).toMatchObject({ fetched: 7, inserted: 0, status: "ok" });
  });

  it("fetches only what's new afterwards, and queues a review of a trade that closed", async () => {
    const [last] = fixtureTxs().slice(-1);
    const provider = new FakeProvider(fixtureTxs().slice(0, -1), 100);
    await startSync(fakeDeps(provider));
    expect(getDb().select().from(aiJobs).all()).toHaveLength(0);
    const newest = provider.txs.at(-1)!.blockTime!;

    provider.txs.push(last);
    await startSync(fakeDeps(provider));
    expect(provider.calls.at(-1)!.fromBlockTime).toBe(newest - 60);
    expect(solanaStatus().counts.transactions).toBe(7);
    expect(getDb().select().from(aiJobs).all()).toMatchObject([{ type: "review_trade", targetId: closedTrade().id }]);
  });

  it("ends well when the last page is empty, as Helius's can be", async () => {
    class EmptyLastPage extends FakeProvider {
      async fetchTransactionsPage(args: Parameters<FakeProvider["fetchTransactionsPage"]>[0]) {
        const page = await super.fetchTransactionsPage(args);
        return { ...page, nextCursor: page.txs.length > 0 ? (page.nextCursor ?? String(this.txs.length)) : null };
      }
    }
    const provider = new EmptyLastPage();
    await startSync(fakeDeps(provider));
    const before = snapshot();
    await startSync(fakeDeps(provider));
    expect(solanaStatus()).toMatchObject({ lastError: null, counts: { transactions: 7 } });
    expect(getDb().select().from(solanaSyncRuns).all()).toMatchObject([{ status: "ok" }, { status: "ok" }]);
    expect(snapshot()).toEqual(before);
  });

  it("doesn't start twice", async () => {
    const provider = new FakeProvider();
    let open!: () => void;
    provider.gate = new Promise((resolve) => (open = resolve));
    const first = startSync(fakeDeps(provider));
    expect(solanaStatus().progress).toBe(0);
    await startSync(fakeDeps(provider));
    expect(() => rebuildAll()).toThrow("A sync is running");
    expect(provider.calls).toHaveLength(1);
    open();
    await first;
    expect(getDb().select().from(solanaSyncRuns).all()).toHaveLength(1);
  });

  it("goes on without token names, and fills them in on the next sync", async () => {
    const provider = new FakeProvider();
    provider.metadataError = http429();
    await startSync(fakeDeps(provider));
    expect(solanaStatus().lastError).toBeNull();
    expect(closedTrade().instrument).toMatch(/^.{4}….{4}$/);
    provider.metadataError = null;
    await startSync(fakeDeps(provider));
    expect(closedTrade().instrument).toMatch(/^T.{3}$/);
    expect(getDb().select().from(solanaTokens).all().every((token) => token.metadataFetchedAt && token.chainCreatedAt)).toBe(true);
  });

  it("keeps a transaction it can't read, without stopping, and reads it on a rebuild", async () => {
    const broken = { ...loadFixture("sell_curve"), fee: "abc" };
    await startSync(fakeDeps(new FakeProvider([...fixtureTxs().slice(0, -1), broken])));
    expect(solanaStatus()).toMatchObject({ lastError: null, counts: { transactions: 7, unreadable: 1 } });
    getDb().update(solanaTransactions).set({ payload: loadFixture("sell_curve") }).where(eq(solanaTransactions.parseStatus, "failed")).run();
    rebuildAll();
    expect(solanaStatus().counts.unreadable).toBe(0);
    expect(closedTrade().outcome).toBe("win");
  });
});

describe("the daily sync", () => {
  it("runs once a day from 07:00 Irish time", async () => {
    const deps = (now: string) => fakeDeps(new FakeProvider(), new FakeRates(), new Date(now));
    const at = (now: string) => startDailySync(new Date(now), deps(now));
    expect(at("2026-01-06T06:59:00Z")).toBeNull();
    await at("2026-01-06T07:00:00Z");
    expect(at("2026-01-06T07:01:00Z")).toBeNull();
    expect(at("2026-01-07T06:59:00Z")).toBeNull();
    await at("2026-01-07T09:30:00Z");
    // In summer 07:00 in Dublin is 06:00 UTC.
    expect(at("2026-07-01T05:59:00Z")).toBeNull();
    expect(at("2026-07-01T06:00:00Z")).not.toBeNull();
  });
});

describe("a position as a trade", () => {
  beforeEach(() => startSync(fakeDeps(new FakeProvider())));

  it("shows its numbers in SOL and euro, with what was bought and sold", () => {
    const trade = getTrade(closedTrade().id);
    expect(trade).toMatchObject({ source: "solana", kind: "live", direction: "long", currency: "SOL", pnl: "0.01125", outcome: "win", open: false, missing: [], size: "256993.928265" });
    // Net: 11,250,000 − 1,312,500 platform − 2,000,000 tips − 29,998 network and priority.
    expect(trade).toMatchObject({ fees: "0.003342498", net: "0.007907502" });
    expect(trade.solana).toMatchObject({ solIn: "0.06", solOut: "0.07125", status: "closed", venue: "pump_curve", eur: { in: "9.00", out: "10.69", fees: "0.50", net: "1.19" }, failedAttempts: 0 });
    expect(trade.solana!.roi).toBeCloseTo(0.1318, 4);
    expect(trade.solana!.fills.map(({ kind, sol }) => [kind, sol])).toEqual([["buy", "0.06"], ["sell", "0.07125"]]);
  });

  it("keeps Egor's side through a rebuild, and only that side can be changed", () => {
    const { id } = closedTrade();
    updateTrade({ id, setup: "Migration", lesson: "Sold too early", tags: ["early exit"], comment: "Nice one", stopPrice: "0.0000001" });
    expect(() => updateTrade({ id, exitPrice: "5" })).toThrow("come from the chain");
    expect(() => updateTrade({ id, kind: "paper" })).toThrow("come from the chain");
    expect(fillTrade(id, { entryPrice: "3", targetPrice: "0.0000005" })).toEqual(["entryPrice"]);
    // What only the old journal asked hangs on the position's key.
    const { positionKey } = getDb().select().from(solanaPositions).where(eq(solanaPositions.tradeId, id)).get()!;
    getDb().insert(solanaReflections).values({ positionKey, grade: "B", entryReason: "Volume before the crowd", updatedAt: NOW }).run();
    const before = getTrade(id);
    expect(before.solana!.reflection).toEqual([{ label: "Grade", text: "B" }, { label: "Why I got in", text: "Volume before the crowd" }]);
    expect(rebuildAll()).toBe(2);
    expect(getTrade(id)).toEqual(before);
    expect(before).toMatchObject({ setup: { name: "Migration" }, lesson: "Sold too early", targetPrice: "0.0000005" });
  });

  it("stays out of later syncs once removed, until it's put back with its notes", async () => {
    const { id } = closedTrade();
    updateTrade({ id, lesson: "Keep me" });
    deleteTrade(id);
    expect(() => getTrade(id)).toThrow("Unknown trade");
    await startSync(fakeDeps(new FakeProvider()));
    rebuildAll();
    expect(listTrades(JANUARY).trades).toHaveLength(1);
    expect(solanaStatus().counts).toMatchObject({ positions: 1, removed: 1, orphaned: 0 });
    expect(restoreRemoved()).toBe(1);
    expect(getTrade(id).lesson).toBe("Keep me");
    expect(solanaStatus().counts).toMatchObject({ positions: 2, removed: 0 });
  });

  it("has stats of its own, never added to another currency's", () => {
    createTrade({ kind: "live", instrument: "MES", direction: "long", entryAt: "2026-01-05 15:00", exitAt: "2026-01-05 15:30", entryPrice: "5000", exitPrice: "5010", size: "1", pnl: "50", fees: "2" });
    const { currency, currencies, stats, solana } = getTradingStats({ ...JANUARY, source: undefined, currency: "SOL" });
    expect({ currency, currencies: currencies.sort() }).toEqual({ currency: "SOL", currencies: ["SOL", "USD"] });
    expect(stats.overall).toMatchObject({ trades: 1, wins: 1, net: 7_907_502 });
    expect(stats.open).toBe(1);
    // Getting a deposit back cost 20,000 lamports, the failed attempt 14,999.
    expect(solana).toMatchObject({ eurNet: "1.19", otherFees: "0.000034999", byHold: [{ label: "15–60 min", trades: 1 }], byAge: [{ label: "2–24 h old" }], byVenue: [{ label: "Bonding curve" }] });
    expect(getTradingStats({ ...JANUARY, source: undefined, currency: "USD" })).toMatchObject({ solana: null, stats: { overall: { net: 4800 } } });
  });

  it("puts the time held, the SOL put in and the return on each row and curve point", () => {
    const { trades: rows } = listTrades(JANUARY);
    expect(closedTrade()).toMatchObject({ onChain: { holdSeconds: expect.any(Number), solIn: 0.06, stillIn: 0, roi: expect.closeTo(0.1318, 3) }, exitTime: expect.stringMatching(/^\d\d:\d\d$/) });
    expect(rows.find((trade) => trade.open)).toMatchObject({ exitAt: null, exitTime: null, onChain: { solIn: 0.08, stillIn: expect.closeTo(0.072, 6), roi: null } });
    expect(getTradingStats(JANUARY).stats.curve).toMatchObject([{ tradeId: closedTrade().id, name: closedTrade().instrument, solIn: 0.06, outcome: "win" }]);
  });

  it("counts a result inside the breakeven band as neither won nor lost", () => {
    getDb().update(solanaWallets).set({ breakevenPct: "50" }).run();
    rebuildAll();
    expect(closedTrade().outcome).toBe("breakeven");
    expect(getTradingStats(JANUARY).stats.overall).toMatchObject({ trades: 1, wins: 0, breakevens: 1, winRate: null, net: 7_907_502 });
  });

  it("is in today's Solana line, apart from futures and forex", () => {
    expect(tradingToday(new Date("2026-01-05T20:00:00Z"))).toMatchObject({ net: [], solana: { trades: 2, netMinor: 7_907_502 } });
  });
});

describe("euro prices", () => {
  it("are asked for once, and a sync works without them", async () => {
    const failing = { candles: async () => Promise.reject(new Error("down")) };
    await startSync(fakeDeps(new FakeProvider(), failing));
    expect(solanaStatus().lastError).toBeNull();
    expect(getTrade(closedTrade().id).solana!.eur).toEqual({ in: null, out: null, fees: null, net: null });

    const rates = new FakeRates();
    await startSync(fakeDeps(new FakeProvider(), rates));
    expect(getTrade(closedTrade().id).solana!.eur.net).toBe("1.19");
    const { calls } = rates;
    await startSync(fakeDeps(new FakeProvider(), rates));
    expect(rates.calls).toBe(calls);
    expect(getDb().select().from(solanaRates).all().every((row) => row.rate === "150")).toBe(true);
  });
});

describe("REST and MCP", () => {
  it("show the wallet, start a rebuild and log it", async () => {
    await startSync(fakeDeps(new FakeProvider()));
    const token = newToken("write");
    expect((await rest("GET", "/solana", { token })).body).toMatchObject({ ready: false, wallet: { address: WALLET }, counts: { positions: 2 } });
    expect((await rest("POST", "/solana/sync", { token, body: {} })).status).toBe(400);
    expect((await rest("POST", "/solana/rebuild", { token, body: {} })).body).toEqual({ positions: 2 });
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ entity: "solana", action: "rebuild", summary: "Rebuilt 2 Solana trades" }]);
    const { body } = await rest("GET", `/trades/${closedTrade().id}`, { token });
    expect(body.trade.solana.eur.net).toBe("1.19");
    const stats = await rest("GET", "/trades/stats?from=2026-01-01&to=2026-01-31&source=solana", { token });
    expect(stats.body).toMatchObject({ currency: "SOL", overall: { net: "0.007907502" }, solana: { eurNet: "1.19" } });

    const client = await mcpClient(newToken("read", "reader"));
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("get_solana_status");
    expect(names).not.toContain("sync_solana");
  });
});
