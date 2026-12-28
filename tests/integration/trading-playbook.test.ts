import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { addSetupExample, getSetup, setupResults, updateSetup } from "@/server/services/setups";
import { addListItem, createTrade, getTrade, getTradingStats, tradingLists, updateTrade } from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const NOW = "2026-12-21T16:00:00Z";

beforeEach(() => {
  process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-1234";
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  const ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, tradingMode: "live" }).run();
});
afterEach(() => void vi.useRealTimers());

const base = { instrument: "GBPJPY", source: "forex" as const, direction: "short" as const, entryPrice: "207.347", exitPrice: "207.114", stopPrice: "207.405", size: "1", currency: "USD" };
const trade = (hour: number, extra: Partial<Parameters<typeof createTrade>[0]> = {}) => createTrade({ ...base, entryAt: `2026-12-21 ${String(hour).padStart(2, "0")}:00`, exitAt: `2026-12-21 ${String(hour).padStart(2, "0")}:30`, pnl: "100", ...extra });

/** A setup with three conditions. */
function sweep() {
  const { id } = addListItem({ kind: "setup", name: "Liquidity sweep", side: "futures_forex" });
  return updateSetup({ id, idea: "Stops get taken before the real move.", conditions: [{ text: "Previous low swept" }, { text: "Gap inverted" }, { text: "Confirmed on 5 minutes" }] });
}

describe("a setup", () => {
  it("keeps its idea and its conditions in order", () => {
    const setup = sweep();
    expect(setup).toMatchObject({ name: "Liquidity sweep", idea: "Stops get taken before the real move.", conditions: [{ text: "Previous low swept", there: 0, checked: 0 }, { text: "Gap inverted" }, { text: "Confirmed on 5 minutes" }] });
    expect(tradingLists().setups).toMatchObject([{ name: "Liquidity sweep", conditions: 3 }]);
    expect(updateSetup({ id: setup.id, idea: "" }).idea).toBeNull();
  });

  it("refuses the same condition twice, one of another setup and a taken name", () => {
    const setup = sweep();
    expect(() => updateSetup({ id: setup.id, conditions: [{ text: "Gap" }, { text: "gap" }] })).toThrow("there twice");
    expect(() => updateSetup({ id: setup.id, conditions: [{ id: 999, text: "Gap" }] })).toThrow("Unknown condition");
    addListItem({ kind: "setup", name: "Breakout" });
    expect(() => updateSetup({ id: setup.id, name: "breakout" })).toThrow("already one called");
    expect(getSetup(setup.id).conditions).toHaveLength(3);
  });

  it("keeps the marks of a condition that is reworded or moved, and gets them back with one that returns", () => {
    const { id, conditions: [swept, gap, confirmed] } = sweep();
    trade(9, { setup: "Liquidity sweep", conditions: ["Gap inverted"] });
    const reordered = updateSetup({ id, conditions: [{ id: gap.id, text: "Fair value gap inverted" }, { id: swept.id, text: swept.text }] });
    expect(reordered.conditions).toMatchObject([{ id: gap.id, text: "Fair value gap inverted", there: 1, checked: 1 }, { id: swept.id, there: 0, checked: 1 }]);
    const back = updateSetup({ id, conditions: [{ id: gap.id, text: gap.text }, { text: "confirmed on 5 MINUTES" }] });
    expect(back.conditions[1]).toMatchObject({ id: confirmed.id, there: 0, checked: 1 });
  });

  it("holds example charts", () => {
    const { id } = sweep();
    addSetupExample(id, { key: "trade/3310c796-3911-49d7-ad32-c13d57c8a4c7", width: 1600, height: 900 });
    expect(getSetup(id).examples).toMatchObject([{ width: 1600, full: expect.stringContaining("/full?") }]);
  });
});

describe("a trade's conditions", () => {
  it("are marked all at once: those that were there, and the rest missing", () => {
    sweep();
    const { id, conditions } = trade(9, { setup: "Liquidity sweep" });
    expect(conditions.map((one) => one.met)).toEqual([null, null, null]);
    expect(updateTrade({ id, conditions: ["previous low swept", "Gap inverted"] }).conditions.map((one) => one.met)).toEqual([true, true, false]);
    expect(updateTrade({ id, conditions: [] }).conditions.map((one) => one.met)).toEqual([false, false, false]);
    expect(updateTrade({ id, lesson: "Wait." }).conditions[0].met).toBe(false);
    expect(updateTrade({ id, conditions: null }).conditions.map((one) => one.met)).toEqual([null, null, null]);
  });

  it("belong to its setup", () => {
    sweep();
    expect(() => trade(9, { conditions: ["Gap inverted"] })).toThrow("no conditions to mark");
    const { id } = trade(9, { setup: "Liquidity sweep", conditions: ["Gap inverted"] });
    expect(() => updateTrade({ id, conditions: ["Something else"] })).toThrow("Unknown condition");
    expect(updateTrade({ id, setup: "Breakout" }).conditions).toEqual([]);
    expect(updateTrade({ id, setup: "Liquidity sweep" }).conditions[1].met).toBe(true);
  });

  it("split the results into everything there and something missing", () => {
    const setup = sweep();
    const all = setup.conditions.map((one) => one.text);
    trade(9, { setup: setup.name, conditions: all });
    trade(10, { setup: setup.name, conditions: all.slice(1), pnl: "-40" });
    trade(11, { setup: setup.name });
    trade(12, { pnl: "-500" });
    const { stats, trades } = setupResults(setup, "futures_forex");
    expect(stats.stats.overall).toMatchObject({ trades: 3, net: 16000 });
    expect(stats.stats.byConditions.map((one) => [one.label, one.trades, one.net])).toEqual([["Everything there", 1, 10000], ["Something missing", 1, -4000]]);
    expect(trades).toHaveLength(3);
    expect(getTradingStats({ setup: "Nothing" }).stats.overall.trades).toBe(0);
    // One dropped from the list no longer counts against a trade.
    updateSetup({ id: setup.id, conditions: setup.conditions.slice(1).map(({ id, text }) => ({ id, text })) });
    expect(setupResults(setup, "futures_forex").stats.stats.byConditions.map((one) => [one.label, one.trades])).toEqual([["Everything there", 2]]);
  });
});

describe("the playbook over MCP and REST", () => {
  it("reads and changes a setup, marks a trade and logs both", async () => {
    const setup = sweep();
    const { id } = trade(9, { setup: setup.name });
    const client = await mcpClient(newToken("write"));
    const changed = await client.callTool({ name: "update_setup", arguments: { id: setup.id, conditions: [{ id: setup.conditions[0].id, text: "Session low swept" }] } });
    expect(JSON.parse((changed.content as { text: string }[])[0].text)).toMatchObject({ setup: { conditions: [{ id: setup.conditions[0].id, text: "Session low swept" }] } });
    await client.callTool({ name: "update_trade", arguments: { id, conditions: ["Session low swept"] } });
    expect(getTrade(id).conditions).toMatchObject([{ met: true }]);
    await client.close();
    const read = await rest("GET", `/trading/setups/${setup.id}`, { token: newToken("read") });
    expect(read.body).toMatchObject({ setup: { conditions: [{ there: 1, checked: 1 }] } });
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toContain("Changed the setup “Liquidity sweep”");
  });
});

describe("the rule that marks itself", () => {
  const RULE = "Followed my strategy";
  const TEXTS = ["Previous low swept", "Gap inverted", "Confirmed on 5 minutes"];
  const resultOf = (id: number) => getTrade(id).rules.find((rule) => rule.name === RULE)?.result ?? null;

  it("is there from the start with the two marked by hand, for futures and forex", () => {
    expect(tradingLists().rules).toMatchObject([
      { name: "Didn't chase the entry", side: "futures_forex", auto: false },
      { name: "Didn't move the target", side: "futures_forex", auto: false },
      { name: RULE, side: "futures_forex", auto: true },
    ]);
  });

  it("is kept with every condition there, broken with one missing, and unmarked with nothing to go by", () => {
    sweep();
    addListItem({ kind: "setup", name: "Breakout" });
    const { id } = trade(9);
    expect(resultOf(id)).toBeNull();
    updateTrade({ id, setup: "Liquidity sweep" });
    expect(resultOf(id)).toBeNull();
    updateTrade({ id, conditions: TEXTS });
    expect(getTrade(id).rules).toMatchObject([{ name: RULE, result: "followed", auto: true }]);
    updateTrade({ id, conditions: TEXTS.slice(1) });
    expect(resultOf(id)).toBe("broken");
    updateTrade({ id, conditions: null });
    expect(resultOf(id)).toBeNull();
    updateTrade({ id, conditions: TEXTS });
    updateTrade({ id, setup: "Breakout" });
    expect(resultOf(id)).toBeNull();
    expect(resultOf(trade(10, { setup: "Liquidity sweep", conditions: TEXTS }).id)).toBe("followed");
  });

  it("stays as it was when the setup's conditions change later, until the trade's own do", () => {
    const setup = sweep();
    const { id } = trade(9, { setup: "Liquidity sweep", conditions: TEXTS });
    updateSetup({ id: setup.id, conditions: [...setup.conditions.map(({ id: conditionId, text }) => ({ id: conditionId, text })), { text: "Above the open" }] });
    // The form sends the same setup again.
    updateTrade({ id, setup: "Liquidity sweep", lesson: "Waited for it" });
    expect(resultOf(id)).toBe("followed");
    updateTrade({ id, conditions: TEXTS });
    expect(resultOf(id)).toBe("broken");
  });

  it("can't be marked by hand, and keeps its result when the others are", () => {
    sweep();
    const { id } = trade(9, { setup: "Liquidity sweep", conditions: TEXTS });
    expect(() => updateTrade({ id, rules: [{ rule: RULE, result: "broken" }] })).toThrow("marks itself from the setup's conditions");
    updateTrade({ id, rules: [{ rule: "Didn't move the target", result: "followed" }] });
    expect(getTrade(id).rules.map(({ name, result }) => [name, result])).toEqual([["Didn't move the target", "followed"], [RULE, "followed"]]);
    updateTrade({ id, rules: [] });
    expect(getTrade(id).rules.map(({ name }) => name)).toEqual([RULE]);
  });

  it("tells Claude why it can't be sent", async () => {
    const { id } = trade(9);
    const client = await mcpClient(newToken("write"));
    const refused = await client.callTool({ name: "update_trade", arguments: { id, rules: [{ rule: RULE, result: "followed" }] } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain("Send conditions instead");
  });
});
