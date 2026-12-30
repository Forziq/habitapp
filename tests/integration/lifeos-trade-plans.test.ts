import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as uploadMedia } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, settings, trades, users } from "@/db/schema";
import { uploadUrl } from "@/server/media-links";
import { completeJob, dismissJob, getJob, jobImages, listQueue } from "@/server/services/ai-queue";
import { addPlanComment, addPlanScreenshot, createPlan, deletePlan, fillPlan, getPlan, keepWaiting, listPlans, openPlans, updatePlan } from "@/server/services/trade-plans";
import { getTradingDay, journalDays, saveTradingDay } from "@/server/services/trading-days";
import { commitImport } from "@/server/services/trade-import";
import { addScreenshot, createTrade, deleteTrade, fillTrade, getSession, getTrade, getTradingStats, linkableTrades, listTrades, removeScreenshot, setScreenshotNote, startSession, tradingToday, updateTrade } from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Mon 21 Dec 2026, 16:00 in Dublin (GMT).
const NOW = "2026-12-21T16:00:00Z";
const TODAY = "2026-12-21";
const FRIDAY = "2026-12-18";
let mediaDir: string;

beforeEach(() => {
  process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-1234";
  mediaDir = mkdtempSync(path.join(tmpdir(), "habit-media-"));
  process.env.MEDIA_DIR = mediaDir;
  delete process.env.MEDIA_ACCOUNT;
  delete process.env.BACKUP_ACCOUNT;
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  const { id } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId: id, tradingMode: "live" }).run();
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(mediaDir, { recursive: true, force: true });
});

const trade = {
  instrument: "MES",
  direction: "long" as const,
  entryAt: "2026-12-21 14:30",
  exitAt: "2026-12-21 14:45",
  entryPrice: "6000",
  exitPrice: "6010",
  stopPrice: "5995",
  size: 2,
  pnl: "100",
};
const plan = { instrument: "MES", direction: "long" as const, entryPrice: "5998.50", stopPrice: "5993.50", targetPrice: "6010", size: 2 };
const parts = { wentWrong: "Nothing.", didWell: "Waited.", nextTime: "Write the target down." };

let shots = 0;
const image = () => ({ key: `trade/00000000-0000-4000-8000-${String(++shots).padStart(12, "0")}`, width: 10, height: 10 });
const openJobs = () => listQueue().groups.flatMap((group) => group.jobs.map((job) => ({ type: group.type, ...job })));
const jobOf = (type: string) => openJobs().find((job) => job.type === type)!.id;
/** Claude reads the job and answers it. */
function review(type: string, extra: object = {}) {
  const id = jobOf(type);
  getJob(id);
  return completeJob({ id, ...parts, ...extra });
}

describe("planned trades", () => {
  it("need one thing filled in, and a screenshot alone is enough", () => {
    expect(() => createPlan({})).toThrow("Fill in at least one thing, or add a screenshot.");
    expect(() => createPlan({ kind: "paper", status: "order_placed" })).toThrow("at least one thing");
    expect(createPlan({}, [image()])).toMatchObject({ day: TODAY, status: "watching", kind: "live", instrument: null, screenshots: [{ after: false }] });
    expect(createPlan({ belief: "It held twice." }).belief).toBe("It held twice.");
    expect(listPlans().plans).toHaveLength(2);
    // Nothing of the refused ones stayed.
    expect(getDb().select().from(trades).all()).toHaveLength(0);
  });

  it("can't be emptied afterwards", () => {
    const { id } = createPlan({}, [image()]);
    expect(() => removeScreenshot(getPlan(id).screenshots[0].id)).toThrow("at least one thing");
    expect(getPlan(id).screenshots).toHaveLength(1);
  });

  it("go on past days but not future ones, and are never backtests", () => {
    expect(createPlan({ ...plan, day: FRIDAY }).day).toBe(FRIDAY);
    expect(() => createPlan({ ...plan, day: "2026-12-22" })).toThrow("future");
    expect(() => createPlan({ ...plan, kind: "backtest" as "live" })).toThrow();
  });

  it("keep a reason only while they're not filled or skipped", () => {
    const { id } = createPlan({ ...plan, status: "not_filled", reason: "I cancelled it", priceAfter: "hit_target" });
    expect(getPlan(id)).toMatchObject({ status: "not_filled", reason: "I cancelled it", priceAfter: "hit_target" });
    expect(updatePlan({ id, status: "watching" })).toMatchObject({ reason: null, priceAfter: "hit_target" });
  });

  it("stay out of the stats, the P&L and the day's trade count, whatever their status", () => {
    startSession({ maxTrades: 2 });
    createTrade(trade);
    const before = { stats: getTradingStats(), today: tradingToday().net, trades: listTrades().trades };
    for (const status of ["watching", "order_placed", "filled", "not_filled", "skipped"] as const) createPlan({ ...plan, status, priceAfter: "hit_target" });
    expect({ stats: getTradingStats(), today: tradingToday().net, trades: listTrades().trades }).toEqual(before);
    expect(getTradingStats({ kind: "paper" }).stats.overall.trades).toBe(0);
    expect(getSession()).toMatchObject({ trades: 1, maxTrades: 2 });
    expect(tradingToday().openPlans.map((p) => p.status)).toEqual(["watching", "order_placed"]);
  });

  it("wait for an answer once their day is over, and move to today", () => {
    const old = createPlan({ ...plan, day: FRIDAY, status: "order_placed" });
    createPlan({ ...plan, day: FRIDAY, status: "skipped" });
    createPlan(plan);
    expect(openPlans().map((p) => [p.day, p.overdue])).toEqual([[FRIDAY, true], [TODAY, false]]);
    // Past midnight it's still the same trading day.
    vi.setSystemTime(new Date("2026-12-22T02:00:00Z"));
    expect(openPlans().filter((p) => p.overdue)).toHaveLength(1);
    expect(keepWaiting(old.id)).toMatchObject({ day: TODAY, status: "order_placed", overdue: false });
    updatePlan({ id: old.id, status: "skipped" });
    expect(() => keepWaiting(old.id)).toThrow("over already");
  });

  it("become a trade, which shows them", () => {
    const { id } = createPlan({ ...plan, status: "order_placed" });
    const taken = createTrade({ ...trade, planId: id });
    expect(getPlan(id)).toMatchObject({ status: "filled", tradeId: taken.id });
    expect(taken.plan).toMatchObject({ id, entryPrice: "5998.50" });
    expect(getSession().trades).toBe(1);
    const other = createPlan(plan);
    expect(() => updatePlan({ id: other.id, tradeId: taken.id })).toThrow("linked to another plan");
    // Changing the status takes the link away, and so does removing the trade.
    expect(updatePlan({ id, status: "not_filled" }).tradeId).toBeNull();
    updatePlan({ id, tradeId: taken.id });
    deleteTrade(taken.id);
    expect(getPlan(id)).toMatchObject({ status: "filled", tradeId: null });
  });

  it("can be linked to an imported trade, not to a backtest", () => {
    const { id } = createPlan(plan);
    commitImport({ csv: "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp\nMESH7,2,6012.25,6015.50,$32.50,12/21/2026 14:31:05,12/21/2026 14:40:10" });
    const backtest = createTrade({ ...trade, kind: "backtest" });
    const candidates = linkableTrades(getPlan(id));
    expect(candidates.map((t) => t.instrument)).toEqual(["MESH7"]);
    expect(updatePlan({ id, tradeId: candidates[0].id }).status).toBe("filled");
    expect(linkableTrades(getPlan(id))).toEqual([]);
    expect(() => updatePlan({ id, tradeId: backtest.id })).toThrow("backtest");
  });
});

describe("a trade that takes over its plan's details", () => {
  const bare = { instrument: null, direction: null, stopPrice: null };

  it("gets what it left empty when it's linked, but never a planned entry or size", () => {
    const { id } = createPlan({ ...plan, setup: "Retest" });
    const taken = createTrade({ ...trade, ...bare, entryPrice: null, size: null });
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id)).toMatchObject({ instrument: "MES", direction: "long", stopPrice: "5993.50", targetPrice: "6010", setup: { name: "Retest" }, entryPrice: null, size: null, missing: ["entryPrice", "size"] });
  });

  it("keeps what it had, and R follows a stop from the plan", () => {
    const { id } = createPlan({ ...plan, stopPrice: "5990" });
    const taken = createTrade({ ...trade, stopPrice: null, targetPrice: "6020" });
    expect(taken.r).toBeNull();
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id)).toMatchObject({ stopPrice: "5990", targetPrice: "6020", entryPrice: "6000", r: 1 });
  });

  it("gets a forex P&L once the plan says which way it went", () => {
    const { id } = createPlan({ source: "forex", instrument: "EURUSD", direction: "long" });
    const taken = createTrade({ source: "forex", entryAt: trade.entryAt, exitAt: trade.exitAt, entryPrice: "1.1000", exitPrice: "1.1010", size: "1" });
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id)).toMatchObject({ pnl: "100.00", pnlAuto: true, missing: [] });
    // One that was worked out already still follows the prices.
    updatePlan({ id, status: "watching", stopPrice: "1.0990" });
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id)).toMatchObject({ stopPrice: "1.0990", pnl: "100.00", pnlAuto: true });
  });

  it("is logged with them, except for a field that was emptied on purpose", () => {
    const { id } = createPlan({ ...plan, setup: "Retest" });
    expect(createTrade({ ...trade, stopPrice: undefined, targetPrice: null, planId: id })).toMatchObject({ stopPrice: "5993.50", targetPrice: null, setup: { name: "Retest" } });
  });

  it("still says what Claude read off the plan's screenshot, and stays empty where Egor took a reading out", () => {
    const { id } = createPlan({}, [image()]);
    fillPlan(id, { stopPrice: "5993.50", targetPrice: "6010" });
    const taken = createTrade({ ...trade, stopPrice: null });
    fillTrade(taken.id, { targetPrice: "6030" });
    updateTrade({ id: taken.id, targetPrice: null });
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id)).toMatchObject({ stopPrice: "5993.50", targetPrice: null, fromScreenshot: ["stopPrice"] });
  });

  it("isn't filled again by later changes to the plan", () => {
    const { id } = createPlan(plan);
    const taken = createTrade({ ...trade, planId: id });
    updateTrade({ id: taken.id, stopPrice: null });
    updatePlan({ id, belief: "It held twice." });
    updatePlan({ id, tradeId: taken.id });
    expect(getTrade(taken.id).stopPrice).toBeNull();
  });
});

describe("trades with missing details", () => {
  it("save with a screenshot alone, on today, and count as a trade taken", () => {
    expect(() => createTrade({})).toThrow("at least one thing");
    const saved = createTrade({}, [image()]);
    expect(saved).toMatchObject({ day: TODAY, entryAt: null, entryTime: null, instrument: null, size: null, missing: ["instrument", "direction", "entryTime", "entryPrice", "size"], reviewQueued: true });
    expect(getSession().trades).toBe(1);
    expect(createTrade({ day: FRIDAY, instrument: "MES" }).day).toBe(FRIDAY);
    expect(() => createTrade({ day: "2026-12-22", instrument: "MES" })).toThrow("future");
    expect(createTrade({ instrument: "MES", exitPrice: "6010" })).toMatchObject({ exitPrice: "6010", open: false });
  });

  it.each([
    ["instrument", { instrument: null }],
    ["direction", { direction: null }],
    ["entryTime", { entryAt: null, exitAt: null }],
    ["entryPrice", { entryPrice: null }],
    ["size", { size: null }],
  ])("stay out of the stats and the day's P&L without %s, until it's filled in", (detail, gap) => {
    const { id, missing } = createTrade({ ...trade, ...gap });
    expect(missing).toEqual([detail]);
    expect(listTrades().trades[0].missing).toEqual([detail]);
    expect(getTradingStats()).toMatchObject({ kinds: [], currencies: [], needDetails: 1, stats: { overall: { trades: 0, net: 0 }, open: 0 } });
    expect(tradingToday().net).toEqual([]);
    updateTrade({ id, instrument: "MES", direction: "long", entryAt: trade.entryAt, entryPrice: "6000", size: 2 });
    expect(getTrade(id).missing).toEqual([]);
    expect(getTradingStats()).toMatchObject({ needDetails: 0, stats: { overall: { trades: 1, net: 10000 } } });
    expect(tradingToday().net).toEqual([{ kind: "live", currency: "USD", net: "100.00", netMinor: 10_000 }]);
  });

  it("move to another day until the entry time says which", () => {
    const { id } = createTrade({ instrument: "MES" });
    expect(updateTrade({ id, day: FRIDAY })).toMatchObject({ day: FRIDAY, entryAt: null });
    expect(updateTrade({ id, entryAt: trade.entryAt })).toMatchObject({ day: TODAY, entryTime: "14:30" });
    expect(() => updateTrade({ id, day: FRIDAY })).toThrow("entry time sets");
    expect(updateTrade({ id, entryAt: null })).toMatchObject({ day: TODAY, entryTime: null });
  });

  it("don't stop an import of the same trade", () => {
    createTrade({ instrument: "MESH7" });
    const csv = "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp\nMESH7,2,6012.25,6015.50,$32.50,12/21/2026 14:31:05,12/21/2026 14:40:10";
    expect(commitImport({ csv }).imported).toBe(1);
  });
});

describe("days", () => {
  it("show up with 0 trades, and can be wrapped up later", () => {
    startSession({ date: FRIDAY, plan: "Only the 6000 retest.", mood: 4 });
    createPlan({ ...plan, day: FRIDAY, status: "not_filled" });
    saveTradingDay({ date: "2026-12-17", noTradesReason: "no_setup" });
    const { days } = journalDays({ from: "2026-12-01", to: TODAY });
    expect(days.map((day) => [day.date, day.session.trades, day.plans.length, day.wrapUp?.noTradesReason ?? null])).toEqual([
      [FRIDAY, 0, 1, null],
      ["2026-12-17", 0, 0, "no_setup"],
    ]);
    const saved = saveTradingDay({ date: FRIDAY, comment: "Didn't chase it." }, [image()]);
    expect(saved).toMatchObject({ session: { plan: "Only the 6000 retest.", mood: 4, trades: 0 }, wrapUp: { comment: "Didn't chase it.", screenshots: [{}] } });
    // Fields left out stay as they are.
    expect(saveTradingDay({ date: FRIDAY, noTradesReason: "order_not_filled" }).wrapUp).toMatchObject({ comment: "Didn't chase it.", noTradesReason: "order_not_filled" });
    expect(getTradingStats().stats.overall.trades).toBe(0);
  });

  it("keep the charts from before trading with the session, for the day's review too", async () => {
    const before = image();
    expect(startSession({ date: FRIDAY }, [before]).screenshots).toMatchObject([{ key: before.key }]);
    // Words saved later leave them be, and nothing is reviewed before the day is wrapped up.
    expect(startSession({ date: FRIDAY, plan: "Only the retest." }).screenshots).toHaveLength(1);
    expect(getTradingDay(FRIDAY).wrapUp).toBeNull();
    expect(openJobs()).toHaveLength(0);

    const after = image();
    const day = saveTradingDay({ date: FRIDAY, comment: "Patient." }, [after]);
    expect(day.wrapUp?.screenshots).toMatchObject([{ key: after.key }]);
    const job = getDb().select().from(aiJobs).where(eq(aiJobs.type, "review_day")).get()!;
    expect(jobImages(getJob(job.id))).toEqual([before.key, after.key]);

    // A comment on one, or another chart, asks for the review again.
    const [shot] = day.session.screenshots;
    dismissJob(job.id);
    setScreenshotNote({ id: shot.id, note: "The level" });
    expect(getTradingDay(FRIDAY)).toMatchObject({ session: { screenshots: [{ note: "The level" }] }, wrapUp: { reviewQueued: true } });
    expect(removeScreenshot(shot.id)).toEqual({ key: before.key });
    expect(getSession(FRIDAY).screenshots).toEqual([]);
  });

  it("need something to save, and a reason only without trades", () => {
    expect(() => saveTradingDay({})).toThrow("Add a comment");
    expect(getTradingDay().wrapUp).toBeNull();
    saveTradingDay({ noTradesReason: "stayed_out" });
    createTrade(trade);
    // A trade logged after all: the reason no longer holds.
    expect(getTradingDay().wrapUp?.noTradesReason).toBeNull();
    expect(() => saveTradingDay({ noTradesReason: "no_setup" })).toThrow("There are trades");
    expect(() => saveTradingDay({ date: "2026-12-22", comment: "x" })).toThrow("future");
  });

  it("keep the filters", () => {
    createTrade({ ...trade, tags: ["FOMO"] });
    createTrade({ ...trade, source: "forex", instrument: "EURUSD", entryAt: "2026-12-18 10:00", exitAt: null, exitPrice: null, pnl: null });
    createPlan({ ...plan, day: "2026-12-17", kind: "paper" });
    startSession({ date: "2026-12-16", plan: "x" });
    const dates = (filter: object) => journalDays({ from: "2026-12-01", to: TODAY, ...filter }).days.map((day) => day.date);
    expect(dates({})).toEqual([TODAY, FRIDAY, "2026-12-17", "2026-12-16"]);
    expect(dates({ source: "forex" })).toEqual([FRIDAY]);
    // A day's session and wrap-up belong to both modes.
    expect(dates({ kind: "paper" })).toEqual(["2026-12-17", "2026-12-16"]);
    expect(dates({ tag: "fomo" })).toEqual([TODAY]);
    expect(dates({ kind: "backtest" })).toEqual([]);
  });
});

describe("what's queued for Claude", () => {
  it("queues a plan once it's over, and again for what's added later", () => {
    const { id } = createPlan(plan);
    addPlanComment({ id, body: "Watching it." });
    expect(openJobs()).toEqual([]);
    updatePlan({ id, status: "not_filled" });
    expect(openJobs()).toMatchObject([{ type: "review_plan", summary: "MES long · Monday 21 December · not filled" }]);
    expect(review("review_plan").plan).toMatchObject({ coach: parts, reviewQueued: false });
    addPlanScreenshot(id, image(), true);
    expect(getPlan(id)).toMatchObject({ reviewQueued: true, coach: parts, screenshots: [{ after: true }] });
    review("review_plan");
    setScreenshotNote({ id: getPlan(id).screenshots[0].id, note: "Two hours later" });
    expect(getPlan(id).reviewQueued).toBe(true);
    updatePlan({ id, status: "watching" });
    expect(openJobs()).toEqual([]);
    deletePlan(id);
    expect(() => getPlan(id)).toThrow("Unknown planned trade");
  });

  it("reviews a filled plan once, with its trade", () => {
    const { id } = createPlan({ ...plan, status: "not_filled" });
    const taken = createTrade(trade);
    review("review_trade");
    updatePlan({ id, tradeId: taken.id });
    expect(openJobs().map((job) => job.type)).toEqual(["review_trade"]);
    expect(getJob(jobOf("review_trade")).trade?.plan?.id).toBe(id);
    review("review_trade");
    addPlanComment({ id, body: "Filled on the second touch." });
    expect(openJobs().map((job) => [job.type, job.targetId])).toEqual([["review_trade", taken.id]]);
  });

  it("queues a day when its wrap-up is saved, and again when it changes", () => {
    createPlan(plan);
    expect(openJobs()).toEqual([]);
    saveTradingDay({ comment: "Quiet." });
    expect(openJobs()).toMatchObject([{ type: "review_day", summary: "Monday 21 December" }]);
    expect(review("review_day").day?.wrapUp).toMatchObject({ coach: parts, reviewQueued: false });
    createTrade({ ...trade, kind: "backtest" });
    expect(getTradingDay().wrapUp?.reviewQueued).toBe(false);
    createTrade(trade);
    expect(getTradingDay().wrapUp?.reviewQueued).toBe(true);
  });

  it("queues another review for what's added while Claude has it", () => {
    const { id } = createPlan({ ...plan, status: "skipped" });
    const job = jobOf("review_plan");
    getJob(job);
    addPlanComment({ id, body: "I was away." });
    completeJob({ id: job, ...parts });
    expect(getPlan(id).reviewQueued).toBe(true);
  });

  it("needs all three parts", () => {
    createTrade(trade);
    expect(() => completeJob({ id: jobOf("review_trade"), wentWrong: "x" })).toThrow("wentWrong, didWell and nextTime");
  });
});

describe("fields Claude fills in from a screenshot", () => {
  it("fills only what's empty, marks it, and says what it left alone", () => {
    const { id } = createTrade({ instrument: "MES", entryPrice: "6000", size: 1 }, [image()]);
    const done = review("review_trade", {
      couldntRead: "The stop.",
      tradeFields: { instrument: "NQ", direction: "short", entryAt: "2026-12-21 14:35", entryPrice: "7000", size: 9, pnl: "12.50", targetPrice: "5990" },
    });
    expect(done.skipped).toEqual(["tradeFields.instrument", "tradeFields.entryPrice", "tradeFields.size"]);
    expect(getTrade(id)).toMatchObject({
      instrument: "MES",
      entryPrice: "6000",
      size: "1",
      direction: "short",
      entryTime: "14:35",
      pnl: "12.50",
      targetPrice: "5990",
      missing: [],
      coach: { couldntRead: "The stop." },
      reviewQueued: false,
    });
    expect(getTrade(id).fromScreenshot.sort()).toEqual(["direction", "entryAt", "pnl", "targetPrice"]);
  });

  it("keeps what Egor typed while Claude was reviewing", () => {
    const { id } = createTrade({ instrument: "MES" }, [image()]);
    const job = jobOf("review_trade");
    getJob(job);
    updateTrade({ id, size: 3 });
    expect(completeJob({ id: job, ...parts, tradeFields: { size: 5 } }).skipped).toEqual(["tradeFields.size"]);
    expect(getTrade(id)).toMatchObject({ size: "3", fromScreenshot: [] });
  });

  it("drops the mark when Egor edits the field, and never refills one he cleared", () => {
    const { id } = createTrade({ instrument: "MES" }, [image()]);
    review("review_trade", { tradeFields: { size: 2, stopPrice: "5995", targetPrice: "6010" } });
    // Saving the form sends every field: the untouched one keeps its mark.
    updateTrade({ id, size: 3, stopPrice: "5995", targetPrice: null });
    expect(getTrade(id)).toMatchObject({ size: "3", targetPrice: null, fromScreenshot: ["stopPrice"] });
    addScreenshot(id, image());
    expect(review("review_trade", { tradeFields: { size: 2, targetPrice: "6010" } }).skipped.sort()).toEqual(["tradeFields.size", "tradeFields.targetPrice"]);
    expect(getTrade(id)).toMatchObject({ size: "3", targetPrice: null });
  });

  it("never moves a trade to another day, adds a setup or touches a worked-out P&L", () => {
    const { id } = createTrade({ source: "forex", instrument: "EURUSD", direction: "long", entryPrice: "1.0845", exitPrice: "1.0870", size: "0.5" }, [image()]);
    expect(getTrade(id)).toMatchObject({ pnl: "125.00", pnlAuto: true });
    const { skipped } = review("review_trade", { tradeFields: { entryAt: "2026-12-18 10:00", setup: "Made up", pnl: "1", stopPrice: "1.0835" } });
    expect(skipped.sort()).toEqual(["tradeFields.entryAt", "tradeFields.pnl", "tradeFields.setup"]);
    expect(getTrade(id)).toMatchObject({ day: TODAY, entryAt: null, setup: null, pnl: "125.00", pnlAuto: true, stopPrice: "1.0835" });
  });

  it("fills a plan's gaps, and a filled one's through its trade", () => {
    const missed = createPlan({ instrument: "MES", entryPrice: "5998.50", status: "not_filled" }, [image()]);
    expect(review("review_plan", { planFields: { entryPrice: "1", priceAfter: "hit_target" } }).skipped).toEqual(["planFields.entryPrice"]);
    expect(getPlan(missed.id)).toMatchObject({ entryPrice: "5998.50", priceAfter: "hit_target", fromScreenshot: ["priceAfter"] });
    updatePlan({ id: missed.id, priceAfter: "went_nowhere" });
    expect(getPlan(missed.id).fromScreenshot).toEqual([]);

    const taken = createPlan({}, [image()]);
    createTrade({ ...trade, planId: taken.id });
    review("review_trade", { planFields: { stopPrice: "5990" }, tradeFields: { targetPrice: "6020" } });
    expect(getPlan(taken.id)).toMatchObject({ stopPrice: "5990", fromScreenshot: ["stopPrice"] });
  });

  it("refuses fields without a screenshot, on a day, and any that are Egor's to write", async () => {
    createTrade({ instrument: "MES" });
    expect(() => review("review_trade", { tradeFields: { size: 1 } })).toThrow("no screenshot");
    saveTradingDay({ comment: "x" });
    expect(() => review("review_day", { planFields: { size: 1 } })).toThrow("nothing to fill in");
    createPlan({ status: "skipped" }, [image()]);
    const client = await mcpClient(newToken("write"));
    for (const planFields of [{ belief: "It looked good." }, { cancelIf: "x" }, { comment: "x" }]) {
      const result = await client.callTool({ name: "complete_ai_job", arguments: { id: jobOf("review_plan"), result: { ...parts, planFields } } });
      expect(result.isError).toBe(true);
    }
    for (const tradeFields of [{ emotions: ["Calm"] }, { comment: "x" }, { lesson: "x" }]) {
      const result = await client.callTool({ name: "complete_ai_job", arguments: { id: jobOf("review_trade"), result: { ...parts, tradeFields } } });
      expect(result.isError).toBe(true);
    }
    expect(openPlans()).toEqual([]);
  });

  it("closes the update tools to Claude while a review is under way, but not to Egor", async () => {
    const { id } = createTrade({ instrument: "MES" }, [image()]);
    const missed = createPlan({ ...plan, status: "not_filled" });
    saveTradingDay({ comment: "Quiet." });
    const token = newToken("write");
    const client = await mcpClient(token);
    const call = (name: string, args: object) => client.callTool({ name, arguments: args as Record<string, unknown> });
    expect((await call("update_trade", { id, size: "1" })).isError).toBeFalsy();
    for (const job of openJobs()) await call("get_ai_job", { id: job.id });
    const refused = await call("update_trade", { id, instrument: "NQ" });
    expect(refused.isError).toBe(true);
    expect((refused.content as { text: string }[])[0].text).toContain("complete_ai_job");
    expect((await call("update_trade_plan", { id: missed.id, belief: "x" })).isError).toBe(true);
    expect((await call("save_trading_day", { comment: "Mine now." })).isError).toBe(true);
    expect((await call("start_session", { mood: 5 })).isError).toBe(true);
    expect(getTrade(id).instrument).toBe("MES");
    expect(getTradingDay().wrapUp?.comment).toBe("Quiet.");
    expect((await rest("PATCH", `/trades/${id}`, { token, body: { size: "4" } })).body.trade.size).toBe("4");
    // Once the review is closed, Claude can change what Egor asks it to.
    dismissJob(getDb().select().from(aiJobs).where(eq(aiJobs.type, "review_trade")).get()!.id);
    expect((await call("update_trade", { id, instrument: "NQ" })).isError).toBeFalsy();
  });
});

describe("over MCP and REST", () => {
  const png = () => sharp({ create: { width: 40, height: 20, channels: 3, background: "#336699" } }).png().toBuffer();
  const upload = async (target: Parameters<typeof uploadUrl>[0]) => {
    const response = await uploadMedia(new Request(`http://localhost:3000${uploadUrl(target)}`, { method: "POST", body: new Uint8Array(await png()) }));
    return { status: response.status, body: await response.json() };
  };

  it("gives Claude a link that adds a picture where it was made for, and nowhere else", async () => {
    const trade = createTrade({ instrument: "MES", direction: "long" });
    const made = createPlan({ instrument: "EURUSD" });
    const client = await mcpClient(newToken("write"));
    const ask = async (args: object) => {
      const said = (await client.callTool({ name: "add_trading_screenshot", arguments: args as Record<string, unknown> })) as { isError?: boolean; content: { text: string }[] };
      return said.isError ? said.content[0].text : JSON.parse(said.content[0].text);
    };
    const send = async (url: string, body: BodyInit) => uploadMedia(new Request(url, { method: "POST", body }));
    const bytes = new Uint8Array(await png());

    const link = await ask({ to: "session" });
    expect(link).toMatchObject({ minutes: 10, addsTo: `the session of ${TODAY}` });
    // The link alone adds nothing.
    expect(getSession(TODAY).screenshots).toEqual([]);
    expect((await send(link.url, bytes)).status).toBe(200);
    expect((await send(link.url, bytes)).status).toBe(200);
    expect(getSession(TODAY).screenshots).toHaveLength(2);
    expect(getTradingDay(TODAY).wrapUp).toBeNull();

    expect((await send((await ask({ to: "wrap_up", date: FRIDAY })).url, bytes)).status).toBe(200);
    expect(getTradingDay(FRIDAY).wrapUp).toMatchObject({ screenshots: [{}], reviewQueued: true });
    expect((await send((await ask({ to: "trade", id: trade.id })).url, bytes)).status).toBe(200);
    expect(getTrade(trade.id).screenshots).toHaveLength(1);
    expect((await send((await ask({ to: "plan", id: made.id, after: true })).url, bytes)).status).toBe(200);
    expect(getPlan(made.id).screenshots).toMatchObject([{ after: true }]);

    // Not a picture, a changed link, and one that has run out.
    expect((await send(link.url, "hello")).status).toBe(400);
    expect((await send(link.url.replace(TODAY, FRIDAY), bytes)).status).toBe(403);
    vi.setSystemTime(Date.now() + 12 * 60_000);
    expect((await send(link.url, bytes)).status).toBe(403);
    expect(getSession(TODAY).screenshots).toHaveLength(2);

    expect(await ask({ to: "trade" })).toBe("Give the trade's id.");
    expect(await ask({ to: "trade", id: 999 })).toMatch(/Unknown/);
    expect(await ask({ to: "session", date: "2099-01-01" })).toBe("That day is in the future.");
    expect((await rest("POST", "/trading/screenshots", { token: newToken("read"), body: { to: "session" } })).status).toBe(403);
    expect(getDb().select().from(activityLog).all().map((entry) => entry.summary)).toContain(`Opened an upload link for the session of ${TODAY}`);
  });

  it("shows Claude the screenshots of plans, their trades and days", async () => {
    const { key, width, height } = (await upload({ kind: "journal" })).body;
    const first = createPlan({ status: "not_filled" }, [{ key, width, height }]);
    expect((await upload({ kind: "plan", planId: first.id, after: true })).status).toBe(200);
    expect((await upload({ kind: "plan", planId: 999, after: false })).status).toBe(404);
    const day = (await upload({ kind: "journal" })).body;
    saveTradingDay({ comment: "Quiet." }, [{ key: day.key, width: day.width, height: day.height }]);

    const client = await mcpClient(newToken("write"));
    const types = async (name: string, args: object) => ((await client.callTool({ name, arguments: args as Record<string, unknown> })).content as { type: string }[]).map((c) => c.type);
    expect(await types("get_trade_plan", { id: first.id })).toEqual(["text", "image", "image"]);
    expect(await types("get_trading_day", {})).toEqual(["text", "image"]);
    expect(await types("get_ai_job", { id: jobOf("review_plan") })).toEqual(["text", "image", "image"]);
    expect(await types("get_ai_job", { id: jobOf("review_day") })).toEqual(["text", "image"]);
    const taken = createTrade({ ...trade, planId: first.id });
    expect(await types("get_trade", { id: taken.id })).toEqual(["text", "image", "image"]);
  });

  it("adds, updates, lists and reads plans and days, and logs the writes", async () => {
    const token = newToken("write");
    const added = await rest("POST", "/trade-plans", { token, body: { ...plan, size: "2" } });
    expect(added.body.plan).toMatchObject({ status: "watching", size: "2" });
    const { id } = added.body.plan;
    const updated = await rest("PATCH", `/trade-plans/${id}`, { token, body: { status: "not_filled", reason: "I cancelled it" } });
    expect(updated.body.plan).toMatchObject({ status: "not_filled", reason: "I cancelled it", reviewQueued: true });
    expect((await rest("GET", "/trade-plans?status=not_filled", { token })).body.plans).toMatchObject([{ id }]);
    expect((await rest("GET", "/trade-plans?status=watching", { token })).body.plans).toEqual([]);
    expect((await rest("GET", `/trade-plans/${id}`, { token })).body.plan.id).toBe(id);
    expect((await rest("POST", "/trading/day", { token, body: { noTradesReason: "order_not_filled" } })).status).toBe(200);
    const day = await rest("GET", `/trading/day?date=${TODAY}`, { token });
    expect(day.body.day).toMatchObject({ date: TODAY, session: { trades: 0 }, plans: [{ id }], trades: [], wrapUp: { noTradesReason: "order_not_filled" } });
    expect(getDb().select().from(activityLog).all().map((entry) => [entry.entity, entry.summary])).toEqual([
      ["trade_plan", `Added the plan MES long (${TODAY}, watching)`],
      ["trade_plan", `Updated the plan MES long (${TODAY}, not filled)`],
      ["trading_day", `Wrapped up the trading day of ${TODAY}`],
    ]);
  });

  it("reads a review's times and money once", async () => {
    const { id } = createTrade({ instrument: "MES" }, [image()]);
    const client = await mcpClient(newToken("write"));
    const result = await client.callTool({
      name: "complete_ai_job",
      arguments: { id: jobOf("review_trade"), result: { ...parts, tradeFields: { entryAt: "2026-12-21 14:30", pnl: "125.50" } } },
    });
    expect(result.isError).toBeFalsy();
    expect(getTrade(id)).toMatchObject({ entryTime: "14:30", pnl: "125.50" });
  });
});
