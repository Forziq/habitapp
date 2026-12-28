import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { aiJobs, settings, tradeTags, trades, users } from "@/db/schema";
import { uploadUrl, verifyUploadUrl } from "@/server/media-links";
import { listQueue } from "@/server/services/ai-queue";
import { screenshotLink, screenshotLinkInput } from "@/server/services/screenshot-link";
import { openSolanaPositions } from "@/server/services/solana-positions";
import { saveWallet, startSync } from "@/server/services/solana-sync";
import { getTradingDay, journalDays, saveTradingDay } from "@/server/services/trading-days";
import { addListItem, archiveListItem, createTrade, getSession, getTrade, getTradingStats, listTrades, setListItemSide, startSession, tradingLists, tradingToday, updateTrade } from "@/server/services/trading";
import { FakeProvider, fakeDeps } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// The wallet of the fixtures traded on this day: one trade that closed, one still open.
const DAY = "2026-01-05";
const both = { from: DAY, to: DAY };

beforeEach(async () => {
  process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-1234";
  delete process.env.HELIUS_API_KEY;
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${DAY}T22:00:00Z`));
  const ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, tradingMode: "live" }).run();
  saveWallet({ address: WALLET, from: null });
  await startSync(fakeDeps(new FakeProvider()));
});
afterEach(() => void vi.useRealTimers());

const solanaTrade = () => listTrades({ ...both, side: "solana" }).trades.find((trade) => !trade.open)!;
const forexTrade = (more = {}) => createTrade({ source: "forex", instrument: "GBPJPY", direction: "long", entryAt: `${DAY} 15:00`, exitAt: `${DAY} 16:00`, entryPrice: "200", exitPrice: "201", size: "1", pnl: "50", ...more });
const names = (side: "futures_forex" | "solana") => tradingLists(false, side).tags.map((tag) => tag.name);

describe("a day traded on both sides", () => {
  it("has a session, trades and wrap-up for each", () => {
    forexTrade();
    startSession({ date: DAY, plan: "London only.", mood: 4, maxTrades: 2 });
    startSession({ date: DAY, side: "solana", plan: "Two tokens at most.", mood: 2, maxTrades: 5 });
    startSession({ date: DAY, side: "solana", bias: "long" });
    saveTradingDay({ date: DAY, comment: "Clean." });
    saveTradingDay({ date: DAY, side: "solana", comment: "Too fast." });

    expect(getSession(DAY)).toMatchObject({ side: "futures_forex", plan: "London only.", mood: 4, trades: 1, bias: null });
    expect(getSession(DAY, "solana")).toMatchObject({ side: "solana", plan: "Two tokens at most.", mood: 2, trades: 2, bias: "long" });
    const [forex, solana] = [getTradingDay(DAY), getTradingDay(DAY, "solana")];
    expect(forex.trades.map((trade) => trade.source)).toEqual(["forex"]);
    expect(solana.trades.map((trade) => trade.source)).toEqual(["solana", "solana"]);
    expect([forex.wrapUp?.comment, solana.wrapUp?.comment]).toEqual(["Clean.", "Too fast."]);
    // Two reviews, told apart in Claude's queue.
    expect(listQueue().groups.find((group) => group.type === "review_day")?.jobs.map((job) => job.summary)).toEqual(["Monday 5 January", "Monday 5 January · Solana"]);
    expect(journalDays({ ...both, side: "solana" }).days).toMatchObject([{ side: "solana", trades: [{}, {}], wrapUp: { comment: "Too fast." } }]);
    expect(journalDays(both).days).toMatchObject([{ side: "futures_forex", trades: [{ source: "forex" }], wrapUp: { comment: "Clean." } }]);
  });

  it("can be without trades on one side though the other had some", () => {
    expect(saveTradingDay({ date: DAY, noTradesReason: "no_setup" }).wrapUp?.noTradesReason).toBe("no_setup");
    expect(() => saveTradingDay({ date: DAY, side: "solana", noTradesReason: "no_setup" })).toThrow("There are trades");
  });

  it("shows each side its own on the cockpit", () => {
    expect(tradingToday()).toMatchObject({ active: false, net: [], session: { trades: 0 }, solana: { trades: 2, netMinor: 7_907_502 } });
    forexTrade();
    expect(tradingToday()).toMatchObject({ active: true, net: [{ currency: "USD", netMinor: 5000 }], session: { trades: 1 }, solana: { trades: 2 } });
    expect(tradingToday(new Date("2026-01-04T20:00:00Z")).solana).toBeNull();
  });

  it("gives each trade the mood of its own session", () => {
    forexTrade();
    startSession({ date: DAY, mood: 5 });
    startSession({ date: DAY, side: "solana", mood: 1 });
    const moods = (side: "futures_forex" | "solana") => getTradingStats({ ...both, side }).stats.byMood.map((group) => group.key);
    expect(moods("futures_forex")).not.toEqual(moods("solana"));
    expect(getTradingStats({ ...both, side: "futures_forex" })).toMatchObject({ currencies: ["USD"], solana: null });
    expect(getTradingStats({ ...both, side: "solana" })).toMatchObject({ currencies: ["SOL"], solana: { eurNet: "1.19" } });
  });
});

describe("tags, setups and rules", () => {
  it("are for one side or both", () => {
    addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "solana" });
    addListItem({ kind: "tag", name: "News spike", polarity: "mistake", side: "futures_forex" });
    expect(names("solana")).toContain("Rugged");
    expect(names("solana")).not.toContain("News spike");
    expect(names("futures_forex")).not.toContain("Rugged");
    for (const side of ["solana", "futures_forex"] as const) expect(names(side)).toContain("FOMO");
    expect(tradingLists().tags).toHaveLength(names("solana").length + 1);
  });

  it("become shared when the other side starts using them", () => {
    addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "solana" });
    // Added again from the side that can't see it.
    addListItem({ kind: "tag", name: "rugged", polarity: "mistake", side: "futures_forex" });
    expect(names("futures_forex")).toContain("Rugged");
    expect(() => addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "solana" })).toThrow("already");

    addListItem({ kind: "rule", name: "No averaging down", side: "solana" });
    forexTrade({ setup: "Sweep", rules: [{ rule: "No averaging down", result: "followed" }] });
    expect(tradingLists().rules.find((rule) => rule.name === "No averaging down")).toMatchObject({ side: null });
    expect(tradingLists().setups).toMatchObject([{ name: "Sweep", side: "futures_forex" }]);
    updateTrade({ id: solanaTrade().id, setup: "Sweep" });
    expect(tradingLists().setups).toMatchObject([{ side: null }]);
  });

  it("stay narrowed when an old trade that has one is saved again", () => {
    const trade = forexTrade({ tags: ["FOMO"], setup: "Sweep" });
    const fomo = tradingLists().tags.find((tag) => tag.name === "FOMO")!;
    setListItemSide("tag", fomo.id, "solana");
    setListItemSide("setup", trade.setup!.id, "solana");
    updateTrade({ id: trade.id, tags: ["FOMO", "Chased"], setup: "Sweep" });
    expect(getTrade(trade.id).tags.map((tag) => tag.name)).toEqual(["Chased", "FOMO"]);
    expect(names("futures_forex")).not.toContain("FOMO");
    expect(tradingLists(false, "futures_forex").setups).toEqual([]);
    expect(() => setListItemSide("rule", 999, null)).toThrow("Unknown item");
  });

  it("don't come back from the archive by themselves", () => {
    const { id } = addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "solana" });
    archiveListItem("tag", id, true);
    expect(() => addListItem({ kind: "tag", name: "Rugged", polarity: "mistake", side: "futures_forex" })).toThrow("already");
    expect(getDb().select().from(tradeTags).where(eq(tradeTags.id, id)).get()).toMatchObject({ archived: true, side: "solana" });
  });
});

describe("open positions", () => {
  it("are the trades that still hold tokens, without the removed ones", () => {
    const open = openSolanaPositions();
    expect(open).toHaveLength(1);
    expect(Number(open[0].basisRemaining)).toBeGreaterThan(0);
    getDb().update(trades).set({ deletedAt: new Date() }).where(eq(trades.id, open[0].tradeId)).run();
    expect(openSolanaPositions()).toEqual([]);
  });
});

describe("a screenshot link", () => {
  it("carries the side, and one from before still means futures and forex", () => {
    const read = (url: string) => {
      const { searchParams } = new URL(url, "http://localhost");
      return verifyUploadUrl(searchParams.get("to"), searchParams.get("exp"), searchParams.get("sig"));
    };
    const link = screenshotLink(screenshotLinkInput.parse({ to: "wrap_up", date: DAY, side: "solana" }));
    expect(link.addsTo).toBe("the Solana wrap-up of 2026-01-05");
    expect(read(link.url)).toEqual({ kind: "wrap_up", date: DAY, side: "solana" });
    const old = uploadUrl({ kind: "session", date: DAY, side: "futures_forex" });
    expect(old).toContain(`to=session:${DAY}&`);
    expect(read(old)).toEqual({ kind: "session", date: DAY, side: "futures_forex" });
  });
});

describe("REST and MCP", () => {
  it("take a side, and mean futures and forex without one", async () => {
    const token = newToken("write");
    await rest("POST", "/trading/session", { token, body: { date: DAY, side: "solana", plan: "Small." } });
    expect((await rest("GET", `/trading/day?date=${DAY}&side=solana`, { token })).body.day).toMatchObject({ side: "solana", session: { plan: "Small." }, trades: [{}, {}] });
    expect((await rest("GET", `/trading/day?date=${DAY}`, { token })).body.day).toMatchObject({ side: "futures_forex", session: { plan: null }, trades: [] });
    expect((await rest("GET", "/trading/lists", { token })).body.tags[0]).toMatchObject({ name: "FOMO", side: null });

    const client = await mcpClient(token);
    await client.callTool({ name: "save_trading_day", arguments: { date: DAY, side: "solana", comment: "Fine." } });
    expect(getTradingDay(DAY, "solana").wrapUp?.comment).toBe("Fine.");
    expect(getTradingDay(DAY).wrapUp).toBeNull();
    // While Claude reviews one side's day, the other side's can still be saved.
    getDb().update(aiJobs).set({ status: "claimed", claimedAt: new Date() }).where(eq(aiJobs.type, "review_day")).run();
    expect(await client.callTool({ name: "save_trading_day", arguments: { date: DAY, side: "solana", comment: "No." } })).toMatchObject({ isError: true });
    expect((await client.callTool({ name: "save_trading_day", arguments: { date: DAY, comment: "Yes." } })).isError).toBeFalsy();
    expect(getTradingDay(DAY, "solana").wrapUp?.comment).toBe("Fine.");
    await client.close();
  });
});
