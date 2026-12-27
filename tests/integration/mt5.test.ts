import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mt5/trades/route";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { listMt5Accounts, mt5Instrument, setMt5Account } from "@/server/services/mt5";
import { createExtensionToken, createMt5Token, listMt5Tokens, revokeToken } from "@/server/services/tokens";
import { addListItem, createTrade, deleteTrade, getTrade, listTrades, tradingLists } from "@/server/services/trading";
import { freshDb, newToken, rest } from "./helpers";

// Mon 4 January 2027, 18:00 in Dublin (GMT). The broker's server is two hours ahead.
const NOW = "2027-01-04T18:00:00Z";
const OFFSET = 120;
const server = (time: string) => Date.parse(`2027-01-04T${time}:00Z`) + OFFSET * 60_000;
const account = { login: "51234567", server: "Broker-Live", currency: "USD", mode: "real" };
const position = (over: Record<string, unknown> = {}) => ({
  position: "900100", symbol: "GBPJPY.r", side: "sell", volume: "1.50000000", openTime: server("15:45"), closeTime: server("16:54"),
  openPrice: "207.34700000", closePrice: "207.11400000", stop: "207.40500000", target: null, profit: "215.70", costs: "10.50", ...over,
});
let token: string;

async function send(trades: object[], over: { token?: string; account?: object } = {}) {
  const request = new Request("http://localhost:3000/api/mt5/trades", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${over.token ?? token}` },
    body: JSON.stringify({ account: { ...account, ...over.account }, offsetMinutes: OFFSET, trades }),
  });
  const response = await POST(request);
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId, tradingMode: "live" }).run();
  token = createMt5Token().token;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("trades from MetaTrader 5", () => {
  it("come in live, on Dublin's clock, in an account of their own, and are queued for review", async () => {
    expect(await send([position()])).toEqual({ status: 200, body: { ok: true, added: 1, filled: 0, known: 0, problems: 0 } });
    const [{ id }] = listTrades().trades;
    expect(getTrade(id)).toMatchObject({
      kind: "live", source: "forex", instrument: "GBPJPY", direction: "short", entryTime: "15:45", exitTime: "16:54", entryPrice: "207.347", exitPrice: "207.114", stopPrice: "207.405", targetPrice: null,
      size: "1.5", pnl: "215.70", fees: "10.50", net: "205.20", currency: "USD", r: 4.02, account: { name: "MetaTrader 4567" }, reviewQueued: true,
    });
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ summary: "MetaTrader sent 1 trade" }]);
    expect(listMt5Accounts()).toMatchObject([{ ending: "4567", live: true, trades: 1 }]);
  });

  it("come in once, and one he removed stays removed", async () => {
    await send([position()]);
    expect((await send([position()])).body).toMatchObject({ added: 0, known: 1 });
    deleteTrade(listTrades().trades[0].id);
    expect((await send([position()])).body).toMatchObject({ added: 0, known: 1 });
    expect(listTrades().trades).toEqual([]);
  });

  it("are left out from a demo account", async () => {
    expect((await send([position()], { account: { mode: "demo" } })).body).toMatchObject({ skipped: "demo", added: 0 });
    expect((await send([position()], { account: { mode: "contest" } })).body).toMatchObject({ skipped: "demo", added: 0 });
    expect(listTrades().trades).toEqual([]);
    expect(tradingLists().accounts).toEqual([]);
    expect(listMt5Accounts()).toMatchObject([{ live: false, accountId: null }]);
  });

  it("fill in one he had logged by hand, and leave what he typed", async () => {
    const mine = createTrade({ source: "forex", kind: "live", instrument: "GBPJPY", direction: "short", entryAt: "2027-01-04 15:44", entryPrice: "207.35", size: "1.5", setup: "Sweep", lesson: "Wait." });
    // Another way round, and too long before: neither is it.
    createTrade({ source: "forex", kind: "live", instrument: "GBPJPY", direction: "long", entryAt: "2027-01-04 15:45", entryPrice: "207.35", size: "1.5" });
    createTrade({ source: "forex", kind: "live", instrument: "GBPJPY", direction: "short", entryAt: "2027-01-04 15:30", entryPrice: "207.35", size: "1.5" });
    expect((await send([position()])).body).toMatchObject({ added: 0, filled: 1 });
    expect(getTrade(mine.id)).toMatchObject({ entryPrice: "207.35", entryTime: "15:44", exitPrice: "207.114", exitTime: "16:54", stopPrice: "207.405", pnl: "215.70", fees: "10.50", lesson: "Wait.", setup: { name: "Sweep" }, account: { name: "MetaTrader 4567" } });
    expect(listTrades().trades).toHaveLength(3);
  });

  it("never fill in a paper trade", async () => {
    createTrade({ source: "forex", kind: "paper", instrument: "GBPJPY", direction: "short", entryAt: "2027-01-04 15:45", entryPrice: "207.35", size: "1.5" });
    expect((await send([position()])).body).toMatchObject({ added: 1, filled: 0 });
  });

  it("count a swap that paid more than the costs as profit", async () => {
    await send([position({ profit: "100.00", costs: "-3.20" })]);
    expect(getTrade(listTrades().trades[0].id)).toMatchObject({ pnl: "103.20", fees: "0.00" });
  });

  it("don't hold each other up", async () => {
    const wrong = position({ position: "900101", closeTime: server("15:00") });
    expect((await send([wrong, position()])).body).toMatchObject({ added: 1, problems: 1 });
  });

  it("go to the account he picks, in the same currency only", async () => {
    const usd = addListItem({ kind: "account", name: "FTMO", source: "forex", currency: "USD" });
    const eur = addListItem({ kind: "account", name: "Euro", source: "forex", currency: "EUR" });
    await send([]);
    const [{ id }] = listMt5Accounts();
    expect(() => setMt5Account(id, eur.id)).toThrow("That account is in EUR");
    setMt5Account(id, usd.id);
    await send([position()]);
    expect(getTrade(listTrades().trades[0].id).account?.name).toBe("FTMO");
  });

  it("need their own token, which opens nothing else", async () => {
    for (const other of [newToken("write"), createExtensionToken().token, "mt5_nope", ""]) expect((await send([position()], { token: other })).status).toBe(401);
    expect((await rest("GET", "/trades", { token })).status).toBe(401);
    revokeToken(listMt5Tokens()[0].id);
    expect((await send([position()])).status).toBe(401);
    expect(listTrades().trades).toEqual([]);
  });

  it("are refused when they don't have the shape", async () => {
    expect((await send([position({ side: "hold" })])).status).toBe(400);
    expect((await send([position({ extra: 1 })])).status).toBe(400);
  });

  it("know a pair under any broker's name", () => {
    expect(["GBPJPY.r", "GBPJPYm", "EURUSD#", "XAUUSDm", "US30.cash", "GER40"].map(mt5Instrument)).toEqual(["GBPJPY", "GBPJPY", "EURUSD", "XAUUSD", "US30", "GER40"]);
  });
});

describe("the add-on", () => {
  const source = readFileSync("public/metatrader/LifeOS.mq5", "utf8");

  it("has no way to trade, and no token in it", () => {
    expect(source).not.toMatch(/OrderSend|CTrade|PositionClose|PositionModify|OrderDelete|Trade\.mqh|#import/);
    expect(source).toMatch(/JournalToken\s+= "";/);
  });

  it("sends the fields the journal asks for", () => {
    for (const field of ["account", "login", "server", "currency", "mode", "offsetMinutes", "trades", ...Object.keys(position())]) expect(source).toContain(`\\"${field}\\"`);
  });
});
