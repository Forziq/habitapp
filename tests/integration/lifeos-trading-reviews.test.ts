import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, trades, tradingDays } from "@/db/schema";
import { cancelJob, completeJob, dismissJob, enqueueJob, getJob } from "@/server/services/ai-queue";
import { saveNews } from "@/server/services/news";
import { saveWallet, solanaStatus, startSync } from "@/server/services/solana-sync";
import { createPlan, getPlan } from "@/server/services/trade-plans";
import { addComment, createTrade, getTrade, listTrades, startSession, tradingToday, updateTrade } from "@/server/services/trading";
import { getTradingDay, journalDays, requestDayReview, saveTradingDay } from "@/server/services/trading-days";
import { freshDb, mcpClient, newToken, rest } from "./helpers";
import { FakeProvider, fakeDeps, fixtureTxs } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";

const TODAY = "2026-12-18"; // a Friday
const COACH = { wentWrong: "Late entry.", didWell: "Kept the stop.", nextTime: "Wait for the close." };
const base = { kind: "live" as const, instrument: "MES", direction: "long" as const, entryAt: `${TODAY} 14:41`, exitAt: `${TODAY} 15:06`, entryPrice: "6000", exitPrice: "6010", size: "1", pnl: "50" };
const openJobs = (type: "review_trade" | "review_day") => getDb().select().from(aiJobs).where(eq(aiJobs.type, type)).all().filter((job) => job.status === "queued" || job.status === "claimed");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T15:20:00Z`) });
  freshDb();
});
afterEach(() => vi.useRealTimers());

describe("a review of the day before it's wrapped up", () => {
  it("needs a trade, a plan or a session to go by", () => {
    expect(() => requestDayReview()).toThrow("nothing to review yet");
    expect(getDb().select().from(tradingDays).all()).toHaveLength(0);
    startSession({ plan: "Only the open." });
    expect(requestDayReview().review).toMatchObject({ reviewQueued: true, coach: null });
    createPlan({ day: "2026-12-17", kind: "live", instrument: "MES" });
    expect(requestDayReview({ date: "2026-12-17" }).review?.reviewQueued).toBe(true);
    expect(() => requestDayReview({ side: "solana" })).toThrow("nothing to review yet");
  });

  it("never counts as a wrap-up", () => {
    createTrade(base);
    const day = requestDayReview();
    expect(day.wrapUp).toBeNull();
    expect(journalDays({ from: TODAY, to: TODAY }).days[0].wrapUp).toBeNull();
    completeJob({ id: openJobs("review_day")[0].id, ...COACH, headline: "One late entry, one good stop" });
    expect(getTradingDay()).toMatchObject({ wrapUp: null, review: { reviewQueued: false, reviewStopped: null, coach: { ...COACH, headline: "One late entry, one good stop" } } });
    // Something new on a wrapped-up day queues its review again. This day isn't one.
    createTrade({ ...base, entryAt: `${TODAY} 15:10`, exitAt: null, exitPrice: null, pnl: null });
    expect(openJobs("review_day")).toHaveLength(0);
    // Nor does a review make an empty wrap-up one.
    expect(() => saveTradingDay({ comment: "" })).toThrow("Add a comment");
    expect(getTradingDay().wrapUp).toBeNull();
  });

  it("doesn't put a day in the journal, or switch the trading strip on", () => {
    startSession({ side: "solana", plan: "Small." });
    requestDayReview({ side: "solana" });
    getDb().insert(tradingDays).values({ date: "2026-12-10", reviewOnly: true, updatedAt: new Date() }).run();
    expect(journalDays({ from: "2026-12-01", to: TODAY }).days).toHaveLength(0);
    expect(tradingToday().active).toBe(false);
  });

  it("turns into the day's review once it's wrapped up", () => {
    createTrade(base);
    requestDayReview();
    const { wrapUp, review } = saveTradingDay({ comment: "Fine." });
    expect(wrapUp).toMatchObject({ comment: "Fine.", reviewQueued: true });
    expect(review?.id).toBe(wrapUp!.id);
    expect(openJobs("review_day")).toHaveLength(1);
    completeJob({ id: openJobs("review_day")[0].id, ...COACH });
    addComment({ id: listTrades().trades[0].id, body: "More." });
    createTrade({ ...base, entryAt: `${TODAY} 13:00`, exitAt: `${TODAY} 13:10` });
    expect(getTradingDay().review?.reviewQueued).toBe(true);
    // Its words can still be cleared: the review is of a day he did wrap up.
    expect(saveTradingDay({ comment: null }).wrapUp).toMatchObject({ comment: null });
  });
});

describe("cancelling a review", () => {
  it("tells what Egor took back from what Claude closed, and only the second has a reason", () => {
    const { id } = createTrade(base);
    cancelJob("review_trade", id);
    expect(getTrade(id)).toMatchObject({ reviewQueued: false, reviewStopped: { by: "egor" } });
    const again = enqueueJob("review_trade", id);
    expect(getTrade(id)).toMatchObject({ reviewQueued: true, reviewStopped: null });
    dismissJob(again.id, "The screenshot is of another trade.");
    expect(getTrade(id).reviewStopped).toEqual({ by: "claude", reason: "The screenshot is of another trade." });
    expect(getDb().select().from(aiJobs).all().map((job) => job.status)).toEqual(["cancelled", "dismissed"]);
  });

  it("queues again by itself after a later change, as before", () => {
    const { id } = createTrade(base);
    cancelJob("review_trade", id);
    addComment({ id, body: "I moved the stop." });
    expect(getTrade(id)).toMatchObject({ reviewQueued: true, reviewStopped: null });
  });

  it("can't be finished by a Claude that had read it already", () => {
    const { id } = createTrade(base);
    const job = openJobs("review_trade")[0];
    getJob(job.id);
    cancelJob("review_trade", id);
    expect(() => completeJob({ id: job.id, ...COACH })).toThrow("cancelled already");
  });

  it("works for a plan and a day too", () => {
    const { id } = createPlan({ instrument: "MES", status: "skipped" });
    cancelJob("review_plan", id);
    expect(getPlan(id).reviewStopped).toEqual({ by: "egor" });
    const { review } = requestDayReview();
    cancelJob("review_day", review!.id);
    expect(getTradingDay()).toMatchObject({ wrapUp: null, review: { reviewQueued: false, reviewStopped: { by: "egor" } } });
    expect(requestDayReview().review?.reviewQueued).toBe(true);
  });
});

describe("a review in one line", () => {
  it("is optional, and 80 characters at most", () => {
    const { id } = createTrade(base);
    const job = openJobs("review_trade")[0];
    expect(getJob(job.id).instructions).toContain("headline");
    expect(() => completeJob({ id: job.id, ...COACH, headline: "x".repeat(81) })).toThrow();
    completeJob({ id: job.id, ...COACH });
    expect(getTrade(id).coach).not.toHaveProperty("headline");
  });
});

describe("held through news", () => {
  const event = (time: string, country: string, impact: string, title: string) => ({ title, country, impact, date: `${TODAY}T${time}:00Z`, forecast: "", previous: "" });
  const feed = [event("13:30", "USD", "High", "Retail sales"), event("15:00", "USD", "Medium", "Consumer sentiment"), event("15:00", "USD", "Low", "Home sales"), event("15:02", "USD", "High", "A speech without a time"), event("15:00", "GBP", "High", "Bank rate")];
  const held = (id: number) => getTrade(id).heldNews.map((news) => `${news.time} ${news.currency} ${news.title}`);

  it("notes high and medium news of its currencies with a set time, when it's saved", () => {
    saveNews(feed);
    expect(held(createTrade(base).id)).toEqual(["15:00 USD Consumer sentiment"]);
    const forex = { ...base, source: "forex" as const, entryPrice: "1.3", exitPrice: "1.31", pnl: "10" };
    expect(held(createTrade({ ...forex, instrument: "GBPJPY" }).id)).toEqual(["15:00 GBP Bank rate"]);
    expect(held(createTrade({ ...forex, instrument: "EURCHF" }).id)).toEqual([]);
    expect(held(createTrade({ ...forex, instrument: "XAUUSD" }).id)).toEqual(["15:00 USD Consumer sentiment"]);
    expect(held(createTrade({ ...base, instrument: "MNQH7" }).id)).toHaveLength(1);
    expect(held(createTrade({ ...base, instrument: "FDAX" }).id)).toEqual([]);
    expect(held(createTrade({ ...base, kind: "backtest" }).id)).toEqual([]);
    expect(held(createTrade({ ...base, entryAt: null, exitAt: null, day: TODAY }).id)).toEqual([]);
  });

  it("follows the trade's times, and an open trade up to now", () => {
    saveNews(feed);
    const { id } = createTrade({ ...base, exitAt: null, exitPrice: null, pnl: null });
    expect(held(id)).toHaveLength(1);
    updateTrade({ id, exitAt: `${TODAY} 14:55`, exitPrice: "6001", pnl: "5" });
    expect(held(id)).toEqual([]);
  });

  it("fills in after a refresh, and a later one never clears it", () => {
    const { id } = createTrade(base);
    expect(held(id)).toEqual([]);
    saveNews(feed);
    expect(held(id)).toHaveLength(1);
    saveNews([{ ...event("13:30", "USD", "High", "Next week"), date: "2026-12-22T13:30:00Z" }]);
    expect(held(id)).toHaveLength(1);
    // Nor does a save once the feed has moved on.
    updateTrade({ id, lesson: "Flat before news." });
    expect(held(id)).toHaveLength(1);
    expect(listTrades().trades[0].heldNews).toHaveLength(1);
    expect(getJob(openJobs("review_trade")[0].id).trade!.heldNews).toHaveLength(1);
  });
});

describe("what a sync brought", () => {
  it("counts the trades that weren't there before", async () => {
    vi.useRealTimers();
    saveWallet({ address: WALLET, from: null });
    expect(solanaStatus().lastRun).toBeNull();
    const txs = fixtureTxs();
    await startSync(fakeDeps(new FakeProvider(txs)));
    expect(solanaStatus().lastRun).toMatchObject({ ok: true, added: 2 });
    await startSync(fakeDeps(new FakeProvider(txs)));
    expect(solanaStatus().lastRun).toMatchObject({ ok: true, added: 0 });
  });
});

describe("over REST and MCP", () => {
  it("queues and cancels a review, and logs both", async () => {
    const token = newToken("write");
    const { id } = createTrade(base);
    expect((await rest("POST", "/reviews/cancel", { token, body: { of: "trade", id } })).body).toEqual({ about: "MES long", reviewQueued: false, reviewStopped: { by: "egor" } });
    expect((await rest("POST", "/reviews", { token, body: { of: "day" } })).body).toMatchObject({ about: `the trading day of ${TODAY}`, reviewQueued: true });
    expect((await rest("GET", "/trading/day", { token })).body.day).toMatchObject({ wrapUp: null, review: { reviewQueued: true } });
    expect((await rest("POST", "/reviews", { token, body: { of: "plan" } })).status).toBe(400);
    expect((await rest("POST", "/reviews", { token, body: { of: "trade", id: 999 } })).status).toBe(404);
    expect((await rest("POST", "/reviews", { token: newToken("read"), body: { of: "day" } })).status).toBe(403);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(["Cancelled the review of MES long", `Queued the review of the trading day of ${TODAY}`]);

    vi.useRealTimers();
    const client = await mcpClient(newToken("write", "mcp"));
    const { content } = await client.callTool({ name: "queue_review", arguments: { of: "trade", id } });
    expect(JSON.parse((content as { text: string }[])[0].text)).toMatchObject({ reviewQueued: true, reviewStopped: null });
    await client.close();
    expect(getDb().select().from(trades).all()).toHaveLength(1);
  });
});
