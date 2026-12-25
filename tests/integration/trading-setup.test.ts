// Closed days, the instruments to pick from, and what the accounts hold.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { practiceRules } from "@/lib/practice-rules";
import { DEFAULT_POSITION_SIZING } from "@/lib/position-size";
import { accountBalances } from "@/server/services/balances";
import { sizeInput, sizePosition, sizingStart } from "@/server/services/position-size";
import * as practice from "@/server/services/practice";
import { savePropRules } from "@/server/services/prop-firms";
import { updateSettings } from "@/server/services/settings";
import { addListItem, archiveListItem, createTrade, tradingLists, tradingToday, updateInstrument } from "@/server/services/trading";
import { getTradingDay, journalDays, saveTradingDay } from "@/server/services/trading-days";
import { MERIDIAN } from "../unit/firms";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

let ownerId: number;
/** A Monday. */
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-07T14:00:00Z"), toFake: ["Date"] });
  freshDb();
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, tradingMode: "paper" }).run();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const forex = (pnl: string, more = {}) =>
  createTrade({ source: "forex", instrument: "GBPJPY", direction: "long", entryAt: "2026-12-07 13:00", exitAt: "2026-12-07 13:30", entryPrice: "200", exitPrice: "200.5", stopPrice: "199.5", size: "0.1", pnl, ...more });

describe("a day the market is closed", () => {
  it("is marked by itself, on futures and forex only", async () => {
    vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
    expect(getTradingDay("2026-12-25").closed).toEqual({ why: "holiday", name: "Christmas Day" });
    expect(getTradingDay("2026-12-26").closed).toEqual({ why: "weekend", name: "Weekend" });
    expect(getTradingDay("2026-12-24").closed).toBeNull();
    expect(getTradingDay("2026-12-25", "solana").closed).toBeNull();
    saveTradingDay({ date: "2026-12-25", comment: "Read back my week." });
    expect(journalDays({ from: "2026-12-20", to: "2026-12-28" }).days).toMatchObject([{ date: "2026-12-25", closed: { why: "holiday" } }]);
    expect((await rest("GET", "/trading/day?date=2026-12-25", { token: newToken("read") })).body.day.closed.name).toBe("Christmas Day");
  });

  it("is only that day: the next one is open again", () => {
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    expect(tradingToday().closed?.name).toBe("Christmas Day");
    vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
    expect(tradingToday().closed).toBeNull();
  });

  it("has no practice account to trade", () => {
    practice.setupPractice({ rules: practiceRules.parse(MERIDIAN), from: undefined });
    vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
    expect(practice.practiceToday()).toHaveLength(1);
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    expect(practice.practiceToday()).toEqual([]);
  });
});

describe("the instruments", () => {
  const names = () => tradingLists().instruments.map(({ name, source }) => `${name} ${source}`);

  it("are kept in capitals, each once, and come back when they're added again", () => {
    const { id } = addListItem({ kind: "instrument", name: " gbpjpy ", source: "forex" });
    addListItem({ kind: "instrument", name: "MES" });
    expect(names()).toEqual(["GBPJPY forex", "MES futures"]);
    expect(() => addListItem({ kind: "instrument", name: "GbpJpy", source: "forex" })).toThrow("already one");
    archiveListItem("instrument", id, true);
    expect(names()).toEqual(["MES futures"]);
    expect(addListItem({ kind: "instrument", name: "GBPJPY", source: "forex" }).id).toBe(id);
    expect(names()).toEqual(["GBPJPY forex", "MES futures"]);
  });

  it("can be changed without touching a trade", () => {
    const { id } = addListItem({ kind: "instrument", name: "GBPJPY", source: "forex" });
    addListItem({ kind: "instrument", name: "XAUUSD", source: "forex" });
    const trade = forex("50");
    expect(updateInstrument({ id, name: "gbpjpy.r" })).toMatchObject({ name: "GBPJPY.R", source: "forex", archived: false });
    expect(trade.instrument).toBe("GBPJPY");
    expect(() => updateInstrument({ id, name: "xauusd" })).toThrow("already one");
    expect(() => updateInstrument({ id })).toThrow("Nothing to change");
    expect(() => updateInstrument({ id: 99, archived: true })).toThrow("Unknown");
  });

  it("can be changed by Claude, which is written down", async () => {
    const client = await mcpClient(newToken("write"));
    await client.callTool({ name: "add_trading_instrument", arguments: { name: "xauusd", source: "forex" } });
    const [{ id }] = tradingLists().instruments;
    await client.callTool({ name: "update_trading_instrument", arguments: { id, archived: true } });
    expect(tradingLists().instruments).toEqual([]);
    expect(getDb().select().from(activityLog).all().map((one) => one.summary)).toEqual(["Added the instrument XAUUSD", "Archived the instrument XAUUSD"]);
    const listed = await rest("GET", "/trading/lists", { token: newToken("read") });
    expect(listed.body.instruments).toEqual([]);
    expect((await rest("POST", "/trading/instruments", { token: newToken("read"), body: { name: "MES", source: "futures" } })).status).toBe(403);
  });
});

describe("what the accounts hold", () => {
  const size = (query: Record<string, unknown>) => sizePosition(sizeInput.parse(query));

  it("is the practice account's balance in Paper mode, after each closed trade", () => {
    const { id } = practice.setupPractice({ rules: practiceRules.parse(MERIDIAN), from: new Date("2026-12-07T09:00:00Z") });
    const [before] = accountBalances("paper");
    expect(before).toMatchObject({ accountId: id, practice: true, source: "forex", profit: 0 });
    forex("250.50");
    forex("-100");
    expect(accountBalances("paper")).toEqual([{ ...before, balance: before.balance + 150_50, profit: 150_50 }]);
    expect(accountBalances("live")).toEqual([]);
    practice.stopAttempt(id);
    expect(accountBalances("paper")).toEqual([]);
  });

  it("is what a position is sized by, unless a balance is given", async () => {
    updateSettings(ownerId, { positionSizing: { ...DEFAULT_POSITION_SIZING, balance: "500" } });
    const { id } = practice.setupPractice({ rules: practiceRules.parse(MERIDIAN), from: new Date("2026-12-07T09:00:00Z") });
    const [{ balance, currency, name }] = accountBalances("paper");
    const asked = { instrument: `EUR${currency === "EUR" ? "USD" : currency}`, distance: "20", rate: "1", riskPercent: "1" };
    expect(size(asked)).toMatchObject({ currency, riskAsked: balance / 10_000, account: { id, name } });
    expect(size({ ...asked, accountId: id })).toMatchObject({ riskAsked: balance / 10_000 });
    expect(size({ ...asked, balance: "2000" })).toMatchObject({ riskAsked: 20, account: null });
    expect(() => size({ ...asked, balance: "2000", accountId: id })).toThrow("not both");
    expect(() => size({ ...asked, accountId: 99 })).toThrow("isn't a forex account");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await sizingStart()).accounts).toMatchObject([{ accountId: id, balance }]);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is a real account's in Live mode, by its live trades", () => {
    const { id } = addListItem({ kind: "account", name: "Real 10K", source: "forex", currency: "USD" });
    savePropRules(id, { firm: "Example", stage: "funded", size: "10000", target: null, dailyLoss: null, drawdown: "1000", drawdownKind: "static", floorStops: null, consistencyPercent: null, payoutDates: [], startedOn: "2026-12-01", dayStartsAt: "23:00" });
    forex("200", { kind: "live", accountId: id });
    expect(accountBalances("live")).toEqual([{ accountId: id, name: "Real 10K", currency: "USD", source: "forex", practice: false, stage: "Funded", balance: 10_200_00, profit: 200_00 }]);
    forex("-1500", { kind: "live", accountId: id });
    expect(accountBalances("live")).toEqual([]);
  });
});
