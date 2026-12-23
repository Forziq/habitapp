import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { PUT as upload } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { aiJobs, setups, solanaAllocations, solanaCorrections, solanaImports, solanaPeriodReviews, solanaWallets, tradeTags, tradingDays, trades } from "@/db/schema";
import { extensionConfig } from "@/server/services/extension";
import { importBackup, importStatus, saveOldFigures } from "@/server/services/solana-import";
import { activeWallet, restoreRemoved, saveWallet, startSync } from "@/server/services/solana-sync";
import { saveTradingDay } from "@/server/services/trading-days";
import { deleteTrade, getTrade, updateTrade } from "@/server/services/trading";
import { CLOSED, fakeBackup, fakeList, keyIn, OLD_WALLET_ID, OPEN, SHOT_IDS } from "../fake-journal";
import { FakeProvider, fakeDeps, loadFixture } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
process.env.MEDIA_DIR = mkdtempSync(join(tmpdir(), "media-"));

beforeEach(() => {
  delete process.env.HELIUS_API_KEY;
  freshDb();
});

const sync = () => startSync(fakeDeps(new FakeProvider()));
const bring = (backup = fakeBackup()) => importBackup(JSON.stringify(backup));
const tradeId = (position: { mint: string; buy: string }, walletId = OLD_WALLET_ID) => getDb().select().from(trades).where(eq(trades.positionKey, keyIn(walletId, position))).get()!.id;
type Backup = ReturnType<typeof fakeBackup>;
const correction = (n: number, type: string, payload: object, event: Backup["tables"]["corrections"][number]["event"] = null) => ({ id: `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`, walletId: OLD_WALLET_ID, type, payload, note: null, createdAt: `2026-01-05T2${n}:00:00.000Z`, event });

describe("bringing the old journal in", () => {
  it("makes its wallet and waits for the sync, which puts every word on its trade", async () => {
    bring();
    expect(activeWallet()).toMatchObject({ id: OLD_WALLET_ID, address: WALLET, breakevenPct: "2" });
    expect(importStatus()).toMatchObject({ backupAt: "2026-01-06T10:00:00.000Z", comparison: null, moved: { reflections: { old: 2, here: 0 }, corrections: { old: 1, here: 0 } } });

    await sync();
    expect(importStatus()!.moved).toEqual({ reflections: { old: 2, here: 2 }, tags: { old: 1, here: 1 }, ruleResults: { old: 1, here: 1 }, corrections: { old: 1, here: 1 }, screenshots: { old: 2, here: 0 } });
    const trade = getTrade(tradeId(CLOSED));
    expect(trade).toMatchObject({ setup: { name: "Narrative" }, lesson: "Let it run", tags: [{ name: "Waited for it", polarity: "positive" }], emotions: [{ name: "Calm (old)" }], rules: [{ name: "Session limit", result: "followed" }] });
    expect(trade.comments).toMatchObject([{ body: "Before the trade: Small size", createdAt: "2026-01-05T20:00:00.000Z" }, { body: "Sold too early." }]);
    expect(trade.coach).toMatchObject({ wentWrong: "A quick exit.\nPlanned: No target was set.", didWell: "Waited for it: Waited 20 minutes.", nextTime: "What would have kept you in?", model: "old/model" });
    expect(trade.solana!.reflection).toEqual([
      { label: "Grade", text: "B" },
      { label: "Confidence", text: "4 of 5" },
      { label: "Terminal", text: "Padre" },
      { label: "Planned", text: "Yes" },
      { label: "Would take it again", text: "No" },
      { label: "Decided by", text: "Good execution" },
      { label: "Target", text: "100%" },
      { label: "Why I got in", text: "Volume before the crowd" },
    ]);
    expect(getTrade(tradeId(OPEN))).toMatchObject({ coach: null, comments: [{ body: "Holding a tenth." }] });
    expect(getDb().select().from(solanaAllocations).all()).toMatchObject([{ amount: 1000n, method: "manual" }]);
    // Old trades aren't queued for a review.
    expect(getDb().select().from(aiJobs).all()).toEqual([]);
  });

  it("brings the days and weeks over to the Solana side, under what a day there already says", () => {
    saveTradingDay({ date: "2026-01-05", side: "solana", comment: "Written here" });
    saveTradingDay({ date: "2026-01-05", comment: "A forex day" });
    bring();
    expect(getDb().select().from(tradingDays).all()).toMatchObject([{ side: "solana", date: "2026-01-05", comment: expect.stringMatching(/^Written here\n\nQuiet day\.\nWent well/) }, { side: "futures_forex", comment: "A forex day" }]);
    expect(getDb().select().from(solanaPeriodReviews).all()).toMatchObject([{ kind: "week", start: "2026-01-05", lessons: "Fewer trades", stats: { best: keyIn(OLD_WALLET_ID, CLOSED), coach: { model: "old/model" } } }]);
    expect(extensionConfig().config.session).toMatchObject({ sessionGapMinutes: 90, breakevenPct: 2 });
  });

  it("uses the lists that are here, and only comes in once", () => {
    getDb().insert(setups).values({ name: "narrative" }).run();
    bring();
    expect(getDb().select().from(setups).all()).toHaveLength(1);
    expect(getDb().select().from(tradeTags).where(eq(tradeTags.name, "Bought the top")).get()).toMatchObject({ archived: true, polarity: "mistake" });
    expect(() => bring()).toThrow("in already");
    expect(getDb().select().from(solanaImports).all()).toHaveLength(1);
  });

  it("changes nothing when the file is wrong", () => {
    const backup = fakeBackup();
    backup.tables.wallets = [];
    expect(() => bring(backup)).toThrow("no wallet");
    expect(() => importBackup("{}")).toThrow("isn't a backup");
    expect(getDb().select().from(solanaWallets).all()).toEqual([]);
  });

  it("joins a wallet that has synced here, and keeps what Egor wrote on a trade", async () => {
    saveWallet({ address: WALLET, from: null });
    await sync();
    const { id } = activeWallet()!;
    updateTrade({ id: tradeId(CLOSED, id), lesson: "Mine", setup: "Migration" });
    bring();
    expect(activeWallet()!.id).toBe(id);
    expect(importStatus()!.moved.reflections).toEqual({ old: 2, here: 2 });
    expect(getTrade(tradeId(CLOSED, id))).toMatchObject({ lesson: "Mine", setup: { name: "Migration" }, comments: [{}, {}, { body: "Lesson in the old journal: Let it run" }] });
  });

  it("reads the history again when the old journal began earlier", async () => {
    saveWallet({ address: WALLET, from: "2026-01-05" });
    await sync();
    bring();
    expect(activeWallet()).toMatchObject({ historyStart: null, backfillComplete: false });
    await sync();
    expect(importStatus()!.moved.reflections.here).toBe(2);
  });

  it("counts for the wallet that is shown, and names one that hasn't come in", async () => {
    const backup = fakeBackup();
    const older = { ...backup.tables.wallets[0], id: "55555555-5555-4555-8555-555555555555", address: OPEN.mint, activatedAt: "2025-01-01T00:00:00.000Z" };
    backup.tables.wallets.unshift(older);
    backup.tables.corrections.push({ ...correction(3, "VOID", { positionKey: keyIn(older.id, CLOSED) }), walletId: older.id });
    bring(backup);
    await sync();
    expect(activeWallet()!.address).toBe(WALLET);
    expect(importStatus()).toMatchObject({ moved: { corrections: { old: 1, here: 1 } }, otherWallets: [`${OPEN.mint.slice(0, 4)}…${OPEN.mint.slice(-4)}`] });
    // Changed to, it has its own count.
    saveWallet({ address: older.address, from: null });
    expect(importStatus()).toMatchObject({ moved: { corrections: { old: 1, here: 0 }, reflections: { old: 0 } }, otherWallets: [] });
  });

  it("applies the corrections, with the notes of a removed trade kept for when it comes back", async () => {
    const backup = fakeBackup();
    const sale = loadFixture("sell_pumpswap").signature;
    backup.tables.corrections = [
      correction(0, "VOID", { positionKey: keyIn(OLD_WALLET_ID, CLOSED) }),
      correction(1, "EXCLUDE_EVENT", { parsedEventId: "123456" }, { signature: sale, eventIndex: 0 }),
      correction(2, "EXCLUDE_EVENT", { parsedEventId: "7" }, { signature: "gone", eventIndex: 0 }),
    ];
    bring(backup);
    await sync();
    expect(importStatus()!.moved).toMatchObject({ reflections: { here: 2 }, corrections: { old: 4, here: 3 } });
    expect(getTrade(tradeId(OPEN)).solana!.fills).toHaveLength(1);
    expect(() => getTrade(tradeId(CLOSED))).toThrow("Unknown trade");

    // Put back here, it stays back: the backup doesn't remove it again.
    expect(restoreRemoved()).toBe(1);
    expect(getTrade(tradeId(CLOSED)).lesson).toBe("Let it run");
    await sync();
    expect(getTrade(tradeId(CLOSED)).comments).toHaveLength(2);
    expect(getDb().select().from(solanaCorrections).all()).toHaveLength(1);
  });
});

describe("comparing the two journals", () => {
  it("finds every trade the same, and says which one isn't", async () => {
    expect(() => saveOldFigures(fakeList())).toThrow("backup first");
    bring();
    await sync();
    saveOldFigures(fakeList());
    expect(importStatus()!.comparison).toMatchObject({ differences: [], old: { trades: 2, net: "0.007907502", eur: "1.19", winRate: "100.0" }, here: { trades: 2, net: "0.007907502", eur: "1.19", winRate: "100.0" } });
    saveOldFigures(fakeList([["2026-01-05 10:40:00", "GIGACAT", CLOSED.mint, "closed", "loss", "-0.01", "-1.5", "0.003", CLOSED.buy]]));
    expect(importStatus()!.comparison!.differences.map((one) => one.what)).toEqual(["Only here", "-0.01 SOL there, 0.007907502 SOL here"]);
  });

  it("is there for Claude and REST", async () => {
    const read = newToken("read");
    expect((await rest("GET", "/solana/import", { token: read })).body).toEqual({ import: null });
    expect((await rest("POST", "/solana/import/screenshots", { token: newToken("write", "w"), body: {} })).status).toBe(404);
    bring();
    expect((await rest("GET", "/solana/import", { token: read })).body.import.moved.tags).toEqual({ old: 1, here: 0 });
    expect((await rest("POST", "/solana/import/screenshots", { token: read, body: {} })).status).toBe(403);
    const names = (await (await mcpClient(newToken("read", "r"))).listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("get_solana_import");
  });
});

const image = async (colour = "#123456") => new Uint8Array(await sharp({ create: { width: 40, height: 30, channels: 3, background: colour } }).webp().toBuffer());
const put = async (url: string, body: Uint8Array) => {
  const response = await upload(new Request(url, { method: "PUT", headers: { "content-type": "image/webp" }, body: body as BodyInit }));
  return { status: response.status, body: await response.json() };
};

describe("the old screenshots", () => {
  it("go on their trades in order, once each, with a checksum to compare", async () => {
    const token = newToken("write");
    const links = async () => (await rest("POST", "/solana/import/screenshots", { token, body: {} })).body;
    bring();
    expect(await links()).toEqual({ total: 2, here: 0, withoutTrade: 2, next: [] });
    await sync();
    const { next } = await links();
    expect(next.map((one: { id: string }) => one.id)).toEqual(SHOT_IDS);
    expect(next[0].path).toMatch(/\.webp$/);

    const bytes = await image();
    const { body } = await put(next[0].url, bytes);
    expect(body.sha256).toBe(Buffer.from(await crypto.subtle.digest("SHA-256", bytes as BufferSource)).toString("hex"));
    expect((await put(next[0].url, bytes)).status).toBe(409);
    expect((await put(next[1].url.replace(SHOT_IDS[1], SHOT_IDS[0]), bytes)).status).toBe(403);
    expect(getTrade(tradeId(CLOSED)).screenshots).toMatchObject([{ note: "Before the entry", width: 40, height: 30 }]);
    expect(await links()).toMatchObject({ here: 1, withoutTrade: 0, next: [{ id: SHOT_IDS[1] }] });
    expect((await rest("POST", "/solana/import/screenshots", { token, body: { skip: 1 } })).body.next).toEqual([]);
    expect(importStatus()!.moved.screenshots).toEqual({ old: 2, here: 1 });
  });
});

describe("removing a trade that has everything", () => {
  it("keeps it out of the comparison, as the old journal does", async () => {
    bring();
    await sync();
    saveOldFigures(fakeList([["2026-01-05 10:10:00", "UP", OPEN.mint, "open", "", "", "", "0.001", OPEN.buy]]));
    deleteTrade(tradeId(CLOSED));
    expect(importStatus()!.comparison!.differences).toEqual([]);
  });
});
