import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { settings, users } from "@/db/schema";
import { calmOf, CALM_SETTINGS_OFF, DEFAULT_CALM_SETTINGS } from "@/lib/trading-calm";
import { settingsFor, updateSettings } from "@/server/services/settings";
import { addListItem, createTrade, listTrades } from "@/server/services/trading";
import { checkSize, getRecentForm, sizeNoteOf } from "@/server/services/trading-form";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T16:00:00Z"));
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, tradingMode: "live" }).run();
  addListItem({ kind: "rule", name: "Wait", side: "futures_forex" });
});
afterEach(() => {
  vi.useRealTimers();
});

type Extra = Partial<Parameters<typeof createTrade>[0]>;

/** The nth MES long of the month, one a day: five points at risk, so $25 a contract. */
function trade(n: number, won: boolean, extra: Extra = {}) {
  const day = `2026-12-${String(n).padStart(2, "0")}`;
  return createTrade({ instrument: "MES", direction: "long", size: 1, entryAt: `${day} 14:30`, exitAt: `${day} 15:00`, entryPrice: "6000", stopPrice: "5995", exitPrice: won ? "6010" : "5995", pnl: won ? "50" : "-25", ...extra }).id;
}

describe("a setting for each idea", () => {
  it("changes one and leaves the others alone", async () => {
    const token = newToken("write");
    const changed = await rest("PATCH", "/settings", { token, body: { tradingLuck: false } });
    expect(changed.status).toBe(200);
    expect(changed.body.settings).toMatchObject({ ...DEFAULT_CALM_SETTINGS, tradingLuck: false });
    const client = await mcpClient(token);
    await client.callTool({ name: "update_settings", arguments: { tradingSizeDrift: 25 } });
    expect(settingsFor(ownerId)).toMatchObject({ ...DEFAULT_CALM_SETTINGS, tradingLuck: false, tradingSizeDrift: 25 });
    expect((await rest("PATCH", "/settings", { token, body: { tradingCompareLast: 15 } })).status).toBe(400);
    updateSettings(ownerId, CALM_SETTINGS_OFF);
    expect(calmOf(settingsFor(ownerId))).toMatchObject({ lead: "money", sizeDrift: 0, luck: false });
  });
});

describe("the figures", () => {
  it("say with each trade whether its rules were kept", () => {
    trade(1, true, { rules: [{ rule: "Wait", result: "followed" }] });
    trade(2, true, { rules: [{ rule: "Wait", result: "broken" }] });
    trade(3, true);
    expect(listTrades().trades.map(({ rules }) => rules)).toEqual([null, "broken", "kept"]);
  });

  it("notes a trade bigger than usual, on it and before it's taken", () => {
    for (let n = 1; n <= 10; n++) trade(n, true);
    const usual = trade(11, true);
    const big = trade(12, false, { size: 2 });
    expect(sizeNoteOf(usual)).toBeNull();
    expect(sizeNoteOf(big)).toEqual({ times: 2, after: "win" });
    const next = { source: "futures", kind: "live", accountId: null, instrument: "MES", direction: "long", entryPrice: "6000", stopPrice: "5995" } as const;
    expect(checkSize({ ...next, size: "3" })).toEqual({ times: 3, after: "loss" });
    expect(checkSize({ ...next, size: "1" })).toBeNull();
    // Paper has no usual size yet, and without a stop there is no risk to compare.
    expect(checkSize({ ...next, size: "3", kind: "paper" })).toBeNull();
    expect(checkSize({ ...next, size: "3", stopPrice: null })).toBeNull();
    updateSettings(ownerId, { tradingSizeDrift: 0 });
    expect([sizeNoteOf(big), checkSize({ ...next, size: "3" })]).toEqual([null, null]);
  });

  it("goes by every trade of its kind and side", () => {
    updateSettings(ownerId, { tradingCompareLast: 10 });
    for (let n = 1; n <= 20; n++) trade(n, n <= 18);
    trade(5, false, { kind: "paper" });
    expect(getRecentForm({ side: "futures_forex", kind: "live", currency: "USD" })).toMatchObject({
      run: { losses: 2, normal: 1 },
      compare: { size: 10, trades: 20, before: { winRate: 1, avgR: 2 }, last: { winRate: 0.8 } },
    });
    expect(getRecentForm({ side: "futures_forex", kind: "paper", currency: "USD" })).toMatchObject({ run: null, compare: { trades: 1, last: null } });
    expect(getRecentForm({ side: "solana", kind: "live", currency: "SOL" }).compare?.trades).toBe(0);
    expect(getRecentForm({ side: "futures_forex", kind: "live", currency: null }).run).toBeNull();
  });

  it("are in the stats Claude reads", async () => {
    for (let n = 1; n <= 12; n++) trade(n, n <= 10, n === 1 ? { pnl: "900" } : n === 12 ? { size: 2 } : {});
    const { body } = await rest("GET", "/trades/stats?from=2026-12-01", { token: newToken("read") });
    expect(body.winRange.low).toBeLessThan(10 / 12);
    expect(body.withoutBest).toEqual({ trade: "MES long", best: "900.00", rest: "400.00" });
    expect(body.recent).toMatchObject({ losingRun: { losses: 2, normal: null }, compare: { size: 20, trades: 12, last: null }, biggerThanUsual: [{ times: 2, after: "loss" }] });
    const empty = await rest("GET", "/trades/stats?from=2025-01-01&to=2025-01-31", { token: newToken("read") });
    expect(empty.body).toMatchObject({ winRange: null, withoutBest: null });
  });
});
