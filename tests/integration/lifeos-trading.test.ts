import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as readMedia } from "@/app/api/media/[kind]/[name]/[variant]/route";
import { POST as uploadMedia } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, settings, trades, users } from "@/db/schema";
import { PRESET_INFO } from "@/lib/trade-csv";
import { imageUrl, uploadUrl, verifyImageUrl } from "@/server/media-links";
import { addCapture } from "@/server/services/inbox";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import { createPlan } from "@/server/services/trade-plans";
import { commitImport, listTemplates, previewImport, recentImports, saveTemplate } from "@/server/services/trade-import";
import { completeJob, getJob, listQueue } from "@/server/services/ai-queue";
import {
  addComment,
  addListItem,
  addScreenshot,
  archiveListItem,
  createTrade,
  deleteTrade,
  getSession,
  getTrade,
  getTradingStats,
  listTrades,
  setScreenshotDrawing,
  setScreenshotNote,
  startSession,
  tradingLists,
  tradingToday,
  updateTrade,
} from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Mon 21 Dec 2026, 16:00 in Dublin (GMT).
const NOW = "2026-12-21T16:00:00Z";
let ownerId: number;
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
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, tradingMode: "live" }).run();
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(mediaDir, { recursive: true, force: true });
});

/** Claude's three parts, as complete_ai_job takes them. */
const parts = { wentWrong: "Nothing.", didWell: "Waited.", nextTime: "Write the target down." };

const base = {
  instrument: "MES",
  direction: "long" as const,
  entryAt: "2026-12-21 14:30",
  exitAt: "2026-12-21 14:45",
  entryPrice: "6000",
  exitPrice: "6010",
  stopPrice: "5995",
  size: 2,
  pnl: "100",
  fees: "4.20",
};

describe("trades", () => {
  it("logs a trade with its numbers, setup, tags and comment, and queues a review", () => {
    addListItem({ kind: "rule", name: "Wait for the close" });
    const trade = createTrade({
      ...base,
      setup: "Opening range",
      tags: ["followed plan"],
      emotions: ["Calm"],
      rules: [{ rule: "Wait for the close", result: "broken" }],
      comment: "Clean break.",
    });
    expect(trade).toMatchObject({
      source: "futures",
      day: "2026-12-21",
      entryTime: "14:30",
      exitTime: "14:45",
      size: "2",
      currency: "USD",
      pnl: "100.00",
      fees: "4.20",
      net: "95.80",
      netMinor: 9580,
      r: 2,
      outcome: "win",
      setup: { name: "Opening range" },
      tags: [{ name: "Followed plan", polarity: "positive" }],
      emotions: [{ name: "Calm" }],
      rules: [{ name: "Wait for the close", result: "broken" }],
      comments: [{ body: "Clean break." }],
      claude: null,
      reviewQueued: true,
    });
  });

  it("belongs to the app day of its entry", () => {
    // 02:30 on the 21st is still the 20th (the day ends at 04:00).
    expect(createTrade({ ...base, entryAt: "2026-12-21 02:30", exitAt: null, exitPrice: null, pnl: null }).day).toBe("2026-12-20");
  });

  it("stays open without an exit, and closes later", () => {
    const open = createTrade({ ...base, exitAt: null, exitPrice: null, pnl: null });
    expect(open).toMatchObject({ net: null, outcome: null, r: null });
    expect(updateTrade({ id: open.id, exitAt: "2026-12-21 15:00", exitPrice: "5995", pnl: "-50" })).toMatchObject({ net: "-54.20", outcome: "loss", r: -1 });
  });

  it("refuses wrong times and unknown names", () => {
    expect(() => createTrade({ ...base, exitAt: "2026-12-21 14:00" })).toThrow("before the entry");
    expect(() => createTrade({ ...base, entryAt: "2026-12-22 09:00", exitAt: null, exitPrice: null })).toThrow("future");
    expect(() => createTrade({ ...base, tags: ["Nope"] })).toThrow("Unknown tag “Nope”");
    expect(() => createTrade({ ...base, entryPrice: "abc" })).toThrow("Entry price isn't a number.");
    expect(getDb().select().from(trades).all()).toHaveLength(0);
  });

  it("takes the account's currency", () => {
    const { id } = addListItem({ kind: "account", name: "FTMO", source: "forex", currency: "eur" });
    expect(createTrade({ ...base, accountId: id, currency: "GBP" })).toMatchObject({ currency: "EUR", account: { name: "FTMO" } });
  });

  it("filters the list by day, source, setup and tag, and pages", () => {
    createTrade({ ...base, setup: "ORB", tags: ["FOMO"] });
    createTrade({ ...base, source: "forex", instrument: "EURUSD", entryAt: "2026-12-18 10:00", exitAt: null, exitPrice: null, pnl: null });
    expect(listTrades().trades.map((t) => t.instrument)).toEqual(["MES", "EURUSD"]);
    expect(listTrades({ from: "2026-12-21" }).trades).toMatchObject([{ entryAt: expect.any(String), exitTime: expect.stringMatching(/^\d\d:\d\d$/), onChain: null }]);
    expect(listTrades({ source: "forex" }).trades[0]).toMatchObject({ exitAt: null, exitTime: null });
    expect(listTrades({ source: "forex" }).trades[0].instrument).toBe("EURUSD");
    expect(listTrades({ setup: "orb" }).trades).toHaveLength(1);
    expect(listTrades({ tag: "fomo" }).trades).toHaveLength(1);
    expect(listTrades({ tag: "Chased" }).trades).toHaveLength(0);
    const first = listTrades({ limit: 1 });
    expect(first.next).toBe(first.trades[0].id);
    expect(listTrades({ limit: 1, before: first.next! }).trades).toHaveLength(1);
  });

  it("hides a removed trade and closes its review", () => {
    const { id } = createTrade(base);
    deleteTrade(id);
    expect(() => getTrade(id)).toThrow("Unknown trade");
    expect(listTrades().trades).toHaveLength(0);
    expect(getDb().select().from(aiJobs).all()).toMatchObject([{ status: "dismissed", error: "The trade was removed." }]);
  });

  it("archives list items out of pickers but keeps them on trades", () => {
    const fomo = tradingLists().tags.find((t) => t.name === "FOMO")!;
    const { id } = createTrade({ ...base, tags: ["FOMO"] });
    archiveListItem("tag", fomo.id, true);
    expect(tradingLists().tags.some((t) => t.name === "FOMO")).toBe(false);
    expect(getTrade(id).tags).toHaveLength(1);
    expect(() => addListItem({ kind: "tag", name: "fomo", polarity: "mistake" })).toThrow("already");
  });
});

describe("sessions, today and stats", () => {
  it("saves the plan and mood of the day, field by field", () => {
    expect(tradingToday()).toMatchObject({ active: false, planDone: false });
    startSession({ mood: 4 });
    startSession({ plan: "Wait for 14:30, one setup only.", bias: "long", maxTrades: 3 });
    expect(getSession()).toEqual({ date: "2026-12-21", side: "futures_forex", plan: "Wait for 14:30, one setup only.", bias: "long", maxTrades: 3, mood: 4, trades: 0, screenshots: [] });
    createTrade(base);
    expect(tradingToday()).toEqual({ active: true, closed: null, planDone: true, session: { ...getSession(), trades: 1 }, net: [{ kind: "live", currency: "USD", net: "95.80", netMinor: 9580 }], openPlans: [], solana: null });
  });

  it("works out stats in the most used currency, with the session's mood", () => {
    startSession({ date: "2026-12-21", mood: 2 });
    createTrade({ ...base, emotions: ["Calm", "Focused"] });
    createTrade({ ...base, pnl: "-60", fees: "0", exitPrice: "5990" });
    createTrade({ ...base, currency: "EUR" });
    const { currency, currencies, stats } = getTradingStats();
    expect({ currency, currencies }).toEqual({ currency: "USD", currencies: ["USD", "EUR"] });
    expect(stats.overall).toMatchObject({ trades: 2, wins: 1, losses: 1, winRate: 0.5, net: 3580, avgR: 0 });
    expect(stats.byMood[0]).toMatchObject({ label: "2 · Low", trades: 2 });
    expect(stats.byEmotion.map((g) => g.label).sort()).toEqual(["Calm", "Focused", "No emotion"]);
    expect(getTradingStats({ currency: "EUR" }).stats.overall.trades).toBe(1);
  });
});

describe("practice trades", () => {
  const backtest = { ...base, kind: "backtest" as const, entryAt: "2024-03-05 14:30", exitAt: "2024-03-05 14:45" };

  it("keeps live, paper and backtest trades apart in the stats", () => {
    createTrade(base);
    createTrade({ ...base, kind: "paper", pnl: "40", fees: "0" });
    createTrade({ ...backtest, pnl: "-30", fees: "0" });
    expect(getTradingStats()).toMatchObject({ kind: "live", stats: { overall: { trades: 1, net: 9580 } } });
    expect(getTradingStats().kinds.sort()).toEqual(["live", "paper"]);
    expect(getTradingStats({ kind: "paper" }).stats.overall).toMatchObject({ trades: 1, net: 4000 });
    expect(getTradingStats({ kind: "backtest" }).stats.overall.trades).toBe(0);
    expect(getTradingStats({ kind: "backtest", from: "2024-01-01" }).stats.overall).toMatchObject({ trades: 1, net: -3000 });
    // With nothing live in the range, the default is what there is.
    expect(getTradingStats({ from: "2024-01-01", to: "2024-12-31" }).kind).toBe("backtest");
  });

  it("starts a trade, a plan and an import in the mode the Trading tab is in, unless they say otherwise", () => {
    const quick = { instrument: "MES" };
    expect(createTrade(quick).kind).toBe("live");
    updateSettings(ownerId, { tradingMode: "paper" });
    expect(createTrade(quick).kind).toBe("paper");
    expect(createTrade({ ...quick, kind: "live" }).kind).toBe("live");
    expect(createPlan({ instrument: "MES" }).kind).toBe("paper");
    expect(createPlan({ instrument: "MES", kind: "live" }).kind).toBe("live");
  });

  it("compares trades that kept their rules with those that broke one", () => {
    addListItem({ kind: "rule", name: "Never chase" });
    addListItem({ kind: "rule", name: "Stop stays put" });
    const marked = (pnl: string, rules: { rule: string; result: "followed" | "broken" }[], extra = {}) => createTrade({ ...base, pnl, fees: "0", rules, ...extra });
    marked("50", [{ rule: "Never chase", result: "followed" }]);
    marked("-20", [{ rule: "Never chase", result: "broken" }, { rule: "Stop stays put", result: "followed" }]);
    marked("-30", [{ rule: "Never chase", result: "broken" }, { rule: "Stop stays put", result: "broken" }], { stopPrice: null });
    // Nothing marked: it says nothing about rules.
    marked("5", []);
    const { byRules, brokenRules, results } = getTradingStats().stats;
    expect(byRules.map(({ key, trades, net }) => [key, trades, net])).toEqual([["kept", 1, 5000], ["broken", 2, -5000]]);
    expect(brokenRules).toEqual([{ name: "Never chase", trades: 2 }, { name: "Stop stays put", trades: 1 }]);
    expect(results).toHaveLength(3);
    expect(results[0].name).toBe("MES long");
  });

  it("leaves backtests out of the day's session, and its mood out of theirs", () => {
    startSession({ mood: 2 });
    createTrade({ ...base, kind: "backtest" });
    expect(tradingToday()).toMatchObject({ session: { trades: 0 }, net: [] });
    expect(getTradingStats({ kind: "backtest" }).stats.byMood[0].label).toBe("Not asked");
    createTrade(base);
    createTrade({ ...base, kind: "paper", fees: "0" });
    expect(tradingToday()).toMatchObject({
      session: { trades: 2 },
      net: [
        { kind: "live", net: "95.80" },
        { kind: "paper", net: "100.00" },
      ],
    });
  });

  it("filters the list by kind, and says which rows are closed without a P&L", () => {
    createTrade(base);
    const { id } = createTrade({ ...backtest, pnl: null });
    expect(listTrades({ kind: "backtest" }).trades).toHaveLength(0);
    expect(listTrades({ kind: "backtest", from: "2024-01-01" }).trades).toMatchObject([{ id, kind: "backtest", open: false, net: null, r: 2 }]);
    expect(listTrades({ kind: "live" }).trades).toHaveLength(1);
  });

  it("marks every trade of an import", () => {
    commitImport({ csv: CSV, kind: "paper" });
    expect(listTrades().trades.map((t) => t.kind)).toEqual(["paper", "paper"]);
  });
});

describe("forex", () => {
  const forex = { source: "forex" as const, instrument: "EURUSD", direction: "long" as const, entryAt: "2026-12-21 10:00", exitAt: "2026-12-21 11:00", entryPrice: "1.0845", exitPrice: "1.0870", stopPrice: "1.0835", size: "0.5" };

  it("gives pips, and P&L from the prices when none is typed", () => {
    const trade = createTrade(forex);
    expect(trade).toMatchObject({ pnl: "125.00", pnlAuto: true, net: "125.00", r: 2.5, pips: { result: 25, risk: 10, target: null } });
    expect(listTrades().trades[0].pips).toBe(25);
    expect(getTradingStats({ source: "forex" }).stats.overall).toMatchObject({ net: 12500, pips: 25 });
    expect(createTrade(base)).toMatchObject({ pips: null, pnlAuto: false });
  });

  it("follows the prices until a P&L is typed", () => {
    const { id } = createTrade(forex);
    expect(updateTrade({ id, exitPrice: "1.0840" })).toMatchObject({ pnl: "-25.00", pnlAuto: true });
    expect(updateTrade({ id, pnl: "-26.10" })).toMatchObject({ pnl: "-26.10", pnlAuto: false });
    expect(updateTrade({ id, exitPrice: "1.0870" })).toMatchObject({ pnl: "-26.10", pnlAuto: false });
    expect(updateTrade({ id, pnl: null })).toMatchObject({ pnl: "125.00", pnlAuto: true });
    expect(updateTrade({ id, source: "futures" })).toMatchObject({ pnl: null, pnlAuto: false, pips: null });
  });

  it("leaves the P&L empty when the account's currency isn't in the pair", () => {
    const { id: accountId } = addListItem({ kind: "account", name: "UK demo", source: "forex", currency: "GBP" });
    expect(createTrade({ ...forex, accountId })).toMatchObject({ pnl: null, pnlAuto: false, pips: { result: 25 } });
  });
});

describe("what goes back to Claude", () => {
  const jobs = () => getDb().select().from(aiJobs).all().map((job) => job.status);
  const review = (id: number) => completeJob({ id, ...parts });
  const jobId = () => listQueue().groups[0].jobs[0].id;
  const shot = { key: "trade/00000000-0000-4000-8000-000000000000", width: 1, height: 1 };

  it("queues a reviewed trade again for a screenshot, a comment on one, or a comment", () => {
    const { id } = createTrade(base);
    review(jobId());
    expect(getTrade(id).reviewQueued).toBe(false);
    addScreenshot(id, shot);
    expect(jobs()).toEqual(["done", "queued"]);
    // One open job, however much is added.
    addComment({ id, body: "Late entry." });
    expect(jobs()).toEqual(["done", "queued"]);
    review(jobId());
    const [{ id: shotId }] = getTrade(id).screenshots;
    setScreenshotNote({ id: shotId, note: "Entry here" });
    expect(getTrade(id)).toMatchObject({ reviewQueued: true, coach: parts, screenshots: [{ note: "Entry here" }] });
    review(jobId());
    setScreenshotNote({ id: shotId, note: "Entry here " });
    setScreenshotNote({ id: shotId, note: "" });
    expect(getTrade(id)).toMatchObject({ reviewQueued: false, screenshots: [{ note: null }] });
  });

  it("keeps a drawing beside its screenshot, and queues the trade again for one", () => {
    const { id } = createTrade(base);
    addScreenshot(id, shot);
    review(jobId());
    const [{ id: shotId }] = getTrade(id).screenshots;
    const line = { tool: "line" as const, colour: "yellow" as const, points: [[0, 0.5], [1, 0.5]] as [number, number][] };
    setScreenshotDrawing({ id: shotId, drawing: [line] });
    expect(getTrade(id)).toMatchObject({ reviewQueued: true, screenshots: [{ key: shot.key, drawing: [line] }] });
    review(jobId());
    setScreenshotDrawing({ id: shotId, drawing: [] });
    expect(getTrade(id)).toMatchObject({ reviewQueued: false, screenshots: [{ drawing: null }] });
    expect(() => setScreenshotDrawing({ id: shotId, drawing: [{ ...line, points: [[0, 0.5], [3, 0.5]] }] })).toThrow();
  });

  it("queues another review for what's added while Claude has the trade", () => {
    const { id } = createTrade(base);
    const first = jobId();
    getJob(first);
    addComment({ id, body: "I moved the stop." });
    review(first);
    expect(jobs()).toEqual(["done", "queued"]);
    // Read again with the comment, and then it's finished.
    const second = jobId();
    expect(getJob(second).trade?.comments).toHaveLength(1);
    review(second);
    expect(jobs()).toEqual(["done", "done"]);
  });

  it("queues a review when a trade closes, but not for a comment Claude writes down", () => {
    const { id } = createTrade({ ...base, exitAt: null, exitPrice: null, pnl: null });
    review(jobId());
    updateTrade({ id, comment: "Said in the chat." });
    expect(getTrade(id).reviewQueued).toBe(false);
    updateTrade({ id, exitAt: "2026-12-21 15:00", exitPrice: "6010", pnl: "100" });
    expect(getTrade(id).reviewQueued).toBe(true);
  });

  it("says in the queue which trades are practice", () => {
    createTrade({ ...base, kind: "backtest" });
    expect(listQueue().groups[0].jobs[0].summary).toBe("MES long · Monday 21 December · backtest");
  });
});

const CSV = [
  "symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration",
  "MESH7,-2,0,0.25,1,2,2,6012.25,6015.50,$32.50,12/21/2026 14:31:05,12/21/2026 14:40:10,9min 5sec",
  "MESH7,-2,0,0.25,3,4,1,6020.00,6018.00,$(10.00),12/21/2026 15:10:00,12/21/2026 15:02:30,7min 30sec",
  "MESH7,-2,0,0.25,3,4,1,6020.00,6018.00,$(10.00),12/21/2026 15:10:00,12/21/2026 15:02:30,7min 30sec",
  "MESH7,-2,0,0.25,5,6,,6020.00,6018.00,$1.00,12/21/2026 15:20:00,12/21/2026 15:22:30,2min",
].join("\n");

describe("CSV import", () => {
  it("previews without saving, then imports the new trades and reports the rest", () => {
    const preview = previewImport({ csv: CSV });
    expect(preview).toMatchObject({ preset: "tradovate", source: "futures", counts: { rows: 4, new: 2, duplicate: 1, error: 1 } });
    expect(preview.rows.map((r) => r.status)).toEqual(["new", "new", "duplicate", "error"]);
    expect(preview.rows[3]).toMatchObject({ row: 5, error: "No size." });
    expect(getDb().select().from(trades).all()).toHaveLength(0);

    const { id: accountId } = addListItem({ kind: "account", name: "Tradovate", currency: "USD" });
    const report = commitImport({ csv: CSV, filename: "Performance.csv", accountId });
    expect(report).toMatchObject({ imported: 2, counts: { duplicate: 1, error: 1 } });
    expect(listTrades().trades.map((t) => [t.direction, t.net])).toEqual([
      ["short", "-10.00"],
      ["long", "32.50"],
    ]);
    expect(getDb().select().from(aiJobs).all()).toHaveLength(2);
    expect(recentImports()[0]).toMatchObject({ filename: "Performance.csv", problems: [{ row: 5, error: "No size." }] });

    expect(previewImport({ csv: CSV }).counts).toMatchObject({ new: 0, duplicate: 3 });
    expect(() => commitImport({ csv: CSV })).toThrow("in the journal already");
  });

  it("uses a saved template for files with its columns", () => {
    const { id: accountId } = addListItem({ kind: "account", name: "Demo", source: "forex", currency: "GBP" });
    const mapping = { ...PRESET_INFO.tradovate.mapping, timeZone: "America/New_York" };
    saveTemplate({ name: "My Tradovate", preset: "tradovate", source: "forex", accountId, mapping });
    saveTemplate({ name: "my tradovate", preset: "tradovate", source: "forex", accountId, mapping });
    expect(listTemplates()).toHaveLength(1);
    const preview = previewImport({ csv: CSV });
    expect(preview).toMatchObject({ source: "forex", accountId });
    expect(preview.rows[0].trade!.entryAt).toBe("2026-12-21T19:31:05.000Z");
  });

  it("asks for a mapping when it doesn't know the columns", () => {
    const preview = previewImport({ csv: "a,b\n1,2" });
    expect(preview).toMatchObject({ preset: null, mapping: null, headers: ["a", "b"], rows: [] });
    expect(() => commitImport({ csv: "a,b\n1,2" })).toThrow("Map the columns first");
    expect(() => previewImport({ csv: "nothing here" })).toThrow("doesn't look like a CSV");
  });
});

const png = () => sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#336699" } }).png().toBuffer();

async function upload(url: string, body: Buffer | string): Promise<Response> {
  return uploadMedia(new Request(`http://localhost:3000${url}`, { method: "POST", body: typeof body === "string" ? body : new Uint8Array(body) }));
}

async function fetchImage(url: string): Promise<Response> {
  const [, , , kind, name, variant] = new URL(url, "http://localhost:3000").pathname.split("/");
  return readMedia(new Request(`http://localhost:3000${url}`), { params: Promise.resolve({ kind, name, variant }) });
}

describe("images", () => {
  it("stores a screenshot resized, and serves it only through its signed link", async () => {
    const { id } = createTrade(base);
    const response = await upload(uploadUrl({ kind: "trade", tradeId: id }), await png());
    expect(response.status).toBe(200);
    const [shot] = getTrade(id).screenshots;
    expect(shot).toMatchObject({ width: 1600, height: 800 });
    const full = await fetchImage(shot.full);
    expect(full.headers.get("content-type")).toBe("image/webp");
    expect((await sharp(Buffer.from(await full.arrayBuffer())).metadata()).width).toBe(1600);
    const thumb = await fetchImage(shot.thumb);
    expect((await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width).toBe(480);
    // The thumb's signature doesn't open the full image, and links run out.
    expect((await fetchImage(shot.thumb.replace("/thumb?", "/full?"))).status).toBe(403);
    vi.setSystemTime(new Date("2026-12-21T16:12:00Z"));
    expect((await fetchImage(shot.full)).status).toBe(403);
    expect((await fetchImage(imageUrl(shot.key, "full"))).status).toBe(200);
  });

  it("refuses expired or altered upload links and files that aren't images", async () => {
    const { id } = createTrade(base);
    const url = uploadUrl({ kind: "trade", tradeId: id });
    expect((await upload(url.replace(`trade:${id}`, "trade:999"), await png())).status).toBe(403);
    expect((await upload(url, "not an image")).status).toBe(400);
    vi.setSystemTime(new Date("2026-12-21T16:12:00Z"));
    expect((await upload(url, await png())).status).toBe(403);
    expect(getTrade(id).screenshots).toHaveLength(0);
    expect(verifyImageUrl("../etc", "full", "1", "x")).toBe(false);
  });

  it("keeps a capture's photo, with or without words", async () => {
    const { key } = await (await upload(uploadUrl({ kind: "capture" }), await png())).json();
    expect(addCapture("", key)).toMatchObject({ text: "Photo", photo: { key } });
    expect(() => addCapture("x", "trade/not-a-key")).toThrow("Unknown photo");
  });
});

describe("review_trade and Claude's tools", () => {
  it("gives Claude the trade with its screenshots as images, and keeps the review apart", async () => {
    const trade = createTrade({ ...base, comment: "Felt rushed." });
    await upload(uploadUrl({ kind: "trade", tradeId: trade.id }), await png());
    const client = await mcpClient(newToken("write"));
    const queue = JSON.parse(((await client.callTool({ name: "list_ai_queue", arguments: {} })).content as { text: string }[])[0].text);
    expect(queue.groups[0]).toMatchObject({ type: "review_trade", jobs: [{ summary: "MES long · Monday 21 December" }] });
    const jobId = queue.groups[0].jobs[0].id;

    const result = (await client.callTool({ name: "get_ai_job", arguments: { id: jobId } })).content as { type: string; text?: string; mimeType?: string }[];
    expect(result.map((c) => c.type)).toEqual(["text", "image"]);
    expect(result[1].mimeType).toBe("image/webp");
    expect(JSON.parse(result[0].text!)).toMatchObject({ trade: { id: trade.id, comments: [{ body: "Felt rushed." }] } });

    const empty = await client.callTool({ name: "complete_ai_job", arguments: { id: jobId } });
    expect(empty.isError).toBe(true);
    await client.callTool({
      name: "complete_ai_job",
      arguments: { id: jobId, result: parts },
    });
    expect(getTrade(trade.id)).toMatchObject({
      comments: [{ body: "Felt rushed." }],
      coach: { ...parts, couldntRead: null },
      reviewQueued: false,
    });
    expect(getDb().select().from(aiJobs).get()).toMatchObject({ status: "done", result: "Reviewed." });
    expect(getDb().select().from(activityLog).all().some((a) => a.entity === "ai_job" && a.source === "mcp")).toBe(true);
  });

  it("takes times and money over MCP as they were sent", async () => {
    const client = await mcpClient(newToken("write"));
    const added = await client.callTool({ name: "add_trade", arguments: { ...base, size: "2" } });
    expect(added.isError).toBeFalsy();
    const { id } = listTrades().trades[0];
    expect(getTrade(id)).toMatchObject({ entryTime: "14:30", pnl: "100.00", fees: "4.20" });
    await client.callTool({ name: "update_trade", arguments: { id, pnl: "125.50" } });
    expect(getTrade(id).pnl).toBe("125.50");
  });

  it("logs, updates, imports and reads trades over REST", async () => {
    const token = newToken("write");
    const added = await rest("POST", "/trades", { token, body: { ...base, size: "1" } });
    expect(added.status).toBe(200);
    const id = added.body.trade.id;
    const updated = await rest("PATCH", `/trades/${id}`, { token, body: { tags: ["Early exit"], comment: "Out too soon." } });
    expect(updated.body.trade).toMatchObject({ tags: [{ name: "Early exit" }], comments: [{ body: "Out too soon." }] });
    const stats = await rest("GET", "/trades/stats?from=2026-12-01&kind=live", { token });
    expect(stats.body).toMatchObject({ kind: "live", kinds: ["live"], currency: "USD", overall: { trades: 1, net: "95.80", profitFactor: null } });
    const preview = await rest("POST", "/trades/import", { token, body: { csv: CSV } });
    expect(preview.body).toMatchObject({ importId: null, counts: { new: 2 } });
    const imported = await rest("POST", "/trades/import", { token, body: { csv: CSV, commit: true } });
    expect(imported.body.importId).toBeGreaterThan(0);
    const list = await rest("GET", "/trades?source=futures&limit=2", { token });
    expect(list.body.trades).toHaveLength(2);
    const session = await rest("POST", "/trading/session", { token, body: { plan: "One setup.", mood: 3 } });
    expect(session.body.session).toMatchObject({ plan: "One setup.", mood: 3, trades: 3 });
    expect((await rest("GET", "/trading/lists", { token })).body.tags.length).toBeGreaterThan(10);
    expect((await rest("POST", "/trades", { token, body: { ...base, entryPrice: "x" } })).status).toBe(400);
  });

  it("refuses Claude when trading is switched off", async () => {
    setClaudeAccess(ownerId, "trading", false);
    createTrade(base);
    const client = await mcpClient(newToken("write"));
    const result = await client.callTool({ name: "list_trades", arguments: {} });
    expect(result.isError).toBe(true);
    const queue = JSON.parse(((await client.callTool({ name: "list_ai_queue", arguments: {} })).content as { text: string }[])[0].text);
    expect(queue.total).toBe(0);
  });
});
