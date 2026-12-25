import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { fxRates, settings, users } from "@/db/schema";
import { DEFAULT_POSITION_SIZING } from "@/lib/position-size";
import { refreshDueRates, storedRates } from "@/server/services/fx-rates";
import { sizingStart } from "@/server/services/position-size";
import { updateSettings } from "@/server/services/settings";
import { fakeFx } from "../fake-fx";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const NOON = new Date("2026-12-23T12:00:00Z");
const later = (hours: number) => new Date(NOON.getTime() + hours * 3_600_000);
const answer = vi.fn<typeof fetch>();
let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.stubGlobal("fetch", answer.mockReset().mockImplementation(async () => Response.json(fakeFx())));
  vi.spyOn(console, "error").mockImplementation(() => {});
  delete (globalThis as { fxTriedAt?: number }).fxTriedAt;
  delete (globalThis as { fxFetching?: Promise<void> }).fxFetching;
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the daily rates", () => {
  it("are fetched when there are none and again after six hours, in one row", async () => {
    await refreshDueRates(NOON);
    await refreshDueRates(later(5));
    expect(answer).toHaveBeenCalledTimes(1);
    answer.mockImplementation(async () => Response.json(fakeFx("2026-12-23")));
    await refreshDueRates(later(6));
    expect(getDb().select().from(fxRates).all()).toHaveLength(1);
    expect(storedRates()).toMatchObject({ date: "2026-12-23", rates: { USD: 1.069 } });
  });

  it("stay as they were when the site is down or sends something else, without asking again at once", async () => {
    await refreshDueRates(NOON);
    const before = storedRates();
    answer.mockResolvedValue(new Response("down", { status: 503 }));
    await refreshDueRates(later(7));
    await refreshDueRates(new Date(later(7).getTime() + 60_000));
    expect(answer).toHaveBeenCalledTimes(2);
    answer.mockResolvedValue(Response.json({ base: "EUR", date: "2026-12-23", rates: { USD: 0 } }));
    await refreshDueRates(later(8));
    expect(answer).toHaveBeenCalledTimes(3);
    expect(storedRates()).toEqual(before);
  });
});

describe("opening the calculator", () => {
  it("fetches the first rates itself, and joins a fetch that is on its way", async () => {
    const [, start] = await Promise.all([refreshDueRates(), sizingStart()]);
    expect(start).toMatchObject({ saved: DEFAULT_POSITION_SIZING, daily: { date: "2026-12-22" } });
    await sizingStart();
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("opens without rates when they can't be had", async () => {
    answer.mockRejectedValue(new Error("offline"));
    expect(await sizingStart()).toEqual({ saved: DEFAULT_POSITION_SIZING, daily: null, accounts: [] });
  });
});

describe("get_position_size", () => {
  const size = (query: string) => rest("GET", `/trading/position-size?${query}`, { token: newToken("read") });

  it("starts from what Egor last used", async () => {
    expect((await size("instrument=EURUSD&distance=20")).body.error.message).toBe("Add your balance.");
    updateSettings(ownerId, { positionSizing: { ...DEFAULT_POSITION_SIZING, balance: "10000" } });
    const { status, body } = await size("instrument=EURUSD&entryPrice=1.0690&stopPrice=1.0670");
    expect(status).toBe(200);
    expect(body).toMatchObject({ lots: 0.53, units: 53000, currency: "EUR", riskAsked: 100, riskTaken: 99.34, pips: 20, conversion: { source: "price", date: null } });
  });

  it("never applies a euro balance or amount to a dollar account", async () => {
    updateSettings(ownerId, { positionSizing: { ...DEFAULT_POSITION_SIZING, balance: "10000", riskIn: "amount", risk: "50" } });
    expect((await size("instrument=EURUSD&distance=20&currency=USD")).body.error.message).toBe("Add what you want to risk.");
    expect((await size("instrument=EURUSD&distance=20&currency=USD&riskPercent=1")).body.error.message).toBe("Add your balance.");
    expect((await size("instrument=EURUSD&distance=20&currency=USD&riskAmount=100")).body.lots).toBe(0.5);
  });

  it("answers Claude, with the date of the rate it used", async () => {
    await refreshDueRates(NOON);
    const client = await mcpClient(newToken("read"));
    const said = (await client.callTool({ name: "get_position_size", arguments: { instrument: "GBPJPY", distance: "50", balance: "10000", riskPercent: 1 } })) as { content: { text: string }[] };
    expect(JSON.parse(said.content[0].text)).toMatchObject({ lots: 0.34, conversion: { from: "JPY", to: "EUR", source: "daily", date: "2026-12-22" } });
  });

  it("refuses what it can't size", async () => {
    expect((await size("instrument=MES&distance=5")).status).toBe(400);
    expect((await size("instrument=EURUSD&distance=0")).status).toBe(400);
    expect((await size("instrument=EURUSD&distance=5&riskPercent=1&riskAmount=5")).body.error.message).toMatch(/not both/);
  });
});
