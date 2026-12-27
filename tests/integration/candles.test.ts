import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { settings, tradeCandles, users } from "@/db/schema";
import { candlesOf, refreshDueCandles } from "@/server/services/candles";
import { createTrade, deleteTrade, updateTrade } from "@/server/services/trading";
import { fakeMassive } from "../fake-massive";
import { freshDb } from "./helpers";

const massive = vi.fn<typeof fetch>();
const answer = async (url: Parameters<typeof fetch>[0]) => {
  const found = fakeMassive(new URL(String(url)))!;
  return Response.json(found.body, { status: found.status });
};
const trade = (over: Partial<Parameters<typeof createTrade>[0]> = {}) =>
  createTrade({ source: "forex", kind: "paper", instrument: "GBPJPY", direction: "short", entryAt: "2026-12-24 15:45", exitAt: "2026-12-24 16:54", entryPrice: "207.347", exitPrice: "207.114", stopPrice: "207.405", size: "1", currency: "USD", pnl: "10", ...over });

beforeEach(() => {
  freshDb();
  // Boxing Day: the 24th is long over.
  vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z"), toFake: ["Date"] });
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId, tradingMode: "paper" }).run();
  vi.stubGlobal("fetch", massive.mockReset().mockImplementation(answer));
  vi.stubEnv("MASSIVE_API_KEY", "secret-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete (globalThis as { candlesPausedUntil?: number }).candlesPausedUntil;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a trade's candles", () => {
  it("come in once its day is over, one trade at a time, with the key in a header", async () => {
    const { id } = trade();
    const newer = trade({ entryAt: "2026-12-24 18:00", exitAt: "2026-12-24 18:10" });
    await refreshDueCandles();
    expect(candlesOf(newer.id)).toMatchObject({ minutes: 1 });
    expect(candlesOf(id)).toBeNull();
    await refreshDueCandles();
    expect(candlesOf(id)!.minutes).toBe(5);
    expect(candlesOf(id)!.candles[0]).toHaveLength(5);
    await refreshDueCandles();
    expect(massive).toHaveBeenCalledTimes(2);
    for (const [url, init] of massive.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/api\.massive\.com\/v2\/aggs\/ticker\/C:GBPJPY\/range\//);
      expect(String(url)).not.toContain("secret-key");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer secret-key");
    }
  });

  it("aren't asked for without a key, for a day that isn't over, an open trade, futures or a removed one", async () => {
    trade({ entryAt: "2026-12-26 11:00", exitAt: "2026-12-26 11:30" });
    trade({ entryAt: "2026-12-24 11:00", exitAt: null, exitPrice: null, pnl: null });
    trade({ source: "futures", instrument: "MES" });
    deleteTrade(trade().id);
    await refreshDueCandles();
    trade();
    vi.stubEnv("MASSIVE_API_KEY", "");
    await refreshDueCandles();
    expect(massive).not.toHaveBeenCalled();
  });

  it("are fetched again when the trade's times change", async () => {
    const { id } = trade();
    await refreshDueCandles();
    updateTrade({ id, entryAt: "2026-12-24 15:30" });
    expect(candlesOf(id)).toBeNull();
    await refreshDueCandles();
    expect(candlesOf(id)).not.toBeNull();
  });

  it("are looked for again later when the feed hasn't got them, and then left", async () => {
    trade();
    massive.mockImplementation(async () => Response.json({ status: "OK", resultsCount: 0 }));
    for (let i = 0; i < 10; i++) {
      await refreshDueCandles();
      await refreshDueCandles();
      vi.setSystemTime(Date.now() + 6 * 3_600_000);
    }
    expect(massive).toHaveBeenCalledTimes(6);
  });

  it("wait an hour when the feed refuses, without costing the trade a try", async () => {
    const { id } = trade();
    massive.mockImplementationOnce(async () => Response.json({ status: "ERROR" }, { status: 429 }));
    await refreshDueCandles();
    await refreshDueCandles();
    expect(massive).toHaveBeenCalledTimes(1);
    expect(getDb().select().from(tradeCandles).all()).toEqual([]);
    vi.setSystemTime(Date.now() + 3_600_000);
    await refreshDueCandles();
    expect(candlesOf(id)).not.toBeNull();
  });
});
