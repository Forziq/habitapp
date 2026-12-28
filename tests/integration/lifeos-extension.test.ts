import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as captures } from "@/app/api/ext/captures/route";
import { GET as getConfig, PUT as putConfig } from "@/app/api/ext/config/route";
import { POST as passes } from "@/app/api/ext/passes/route";
import { POST as screenshotUrl } from "@/app/api/ext/screenshot-url/route";
import { PUT as upload } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { activityLog, setups, solanaCaptures, solanaPasses, trades } from "@/db/schema";
import { sessionState } from "@/server/services/extension";
import { createExtensionToken, listExtensionTokens, listTokens, revokeToken, verifyToken } from "@/server/services/tokens";
import { rebuildAll, saveWallet, startSync } from "@/server/services/solana-sync";
import { deleteTrade, getTrade, listTrades, removeScreenshot } from "@/server/services/trading";
import { CLOSED } from "../fixtures/solana/positions";
import { FakeProvider, fakeDeps } from "../fake-solana";
import { WALLET } from "../fixtures/solana/wallet";
import { freshDb, newToken, rest } from "./helpers";

process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
process.env.MEDIA_DIR = mkdtempSync(join(tmpdir(), "media-"));

let token: string;
beforeEach(() => {
  freshDb();
  token = createExtensionToken().token;
});

type Route = (request: Request) => Promise<Response>;
async function call(route: Route, method: "GET" | "POST" | "PUT", body?: unknown, authorization = `Bearer ${token}`) {
  const response = await route(new Request("http://localhost:3000/api/ext/x", { method, headers: { authorization }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}
const sync = () => startSync(fakeDeps(new FakeProvider()));
const capture = (more: object = {}) => ({
  clientCaptureId: "cap-1",
  mint: CLOSED.mint,
  capturedAt: "2026-01-05T10:39:55.000Z",
  source: "padre",
  strategy: "Narrative",
  decisionMs: 4200,
  typedAmountSol: 0.06,
  stats: { badge: "pass", holders: 120, somethingNew: 3 },
  ignoredWarnings: [],
  matchedPost: null,
  ...more,
});
const theTrade = () => getTrade(listTrades({ from: "2026-01-01", to: "2026-01-31", source: "solana" }).trades.find((trade) => !trade.open)!.id);

describe("the extension's token", () => {
  it("has the shape the extension expects, and opens nothing else", async () => {
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifyToken(token)).toBeNull();
    expect((await rest("GET", "/today", { token })).status).toBe(401);
    expect(listTokens()).toEqual([]);
    expect(listExtensionTokens()).toMatchObject([{ name: "Chrome extension", lastUsedAt: null }]);
    expect((await call(getConfig, "GET")).status).toBe(200);
    expect(listExtensionTokens()[0].lastUsedAt).not.toBeNull();
  });

  it("gets the same answer whatever is wrong with it", async () => {
    const wrong = ["", "Bearer", "Bearer nope", `Bearer ${"x".repeat(43)}`, `Basic ${token}`, `Bearer ${newToken("write")}`];
    for (const [route, method] of [[getConfig, "GET"], [putConfig, "PUT"], [captures, "POST"], [passes, "POST"], [screenshotUrl, "POST"]] as const) {
      for (const authorization of wrong) expect(await call(route, method, method === "GET" ? undefined : {}, authorization)).toEqual({ status: 401, body: { error: "unauthorized" } });
    }
    revokeToken(listExtensionTokens()[0].id);
    expect((await call(getConfig, "GET")).status).toBe(401);
  });
});

describe("its settings", () => {
  it("start as the extension's own, older than anything saved there", async () => {
    const { body } = await call(getConfig, "GET");
    expect(body).toMatchObject({ version: 1, config: { version: 1, session: { timezone: "Europe/Dublin", dayStartHour: 4, sessionGapMinutes: 120, breakevenPct: 1 }, strategiesEnabled: true }, syncedAt: null, sessionState: { tradesThisSession: 0, openPositions: 0, consecutiveLosses: 0, lastLossClosedAt: null, dayNetSol: "0" } });
    expect(body.config.rules).toHaveLength(8);
    expect(body.updatedAt).toMatchObject({ rules: "1970-01-01T00:00:00.000Z", badge: "1970-01-01T00:00:00.000Z" });
    expect(Date.parse(body.updatedAt.session)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("take each part that was saved later, and never the session", async () => {
    const { config } = (await call(getConfig, "GET")).body;
    const later = "2026-12-01T10:00:00.000Z";
    const sections = { strategies: { value: { strategies: ["scalp"], strategiesEnabled: false }, updatedAt: later }, session: { value: { ...config.session, dayStartHour: 0 }, updatedAt: later } };
    const saved = await call(putConfig, "PUT", { sections });
    expect(saved.body).toMatchObject({ version: 2, accepted: ["strategies"], rejected: ["session"], config: { strategies: ["scalp"], strategiesEnabled: false, session: { dayStartHour: 4 } }, updatedAt: { strategies: later } });
    // The same save again, or an older one, changes nothing.
    expect((await call(putConfig, "PUT", { sections })).body).toMatchObject({ version: 2, accepted: [], rejected: ["session", "strategies"] });
    expect((await call(getConfig, "GET")).body.config.strategies).toEqual(["scalp"]);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(["Changed the extension's settings (strategies)"]);
  });

  it("refuse what doesn't fit, whole", async () => {
    for (const body of [null, {}, { sections: {} }, { sections: { wallet: { value: {}, updatedAt: "2026-12-01T10:00:00.000Z" } } }, { sections: { strategies: { value: { strategies: [""], strategiesEnabled: true }, updatedAt: "2026-12-01T10:00:00.000Z" } } }]) {
      expect(await call(putConfig, "PUT", body)).toMatchObject({ status: 400, body: { error: "invalid" } });
    }
  });
});

describe("how the session is going", () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 0, 5, 12) + minutes * 60_000);
  const trade = (opened: number, closed: number | null, netPnl: bigint, outcome: "win" | "loss" | "breakeven" | null) => ({ status: closed === null ? ("open" as const) : ("closed" as const), outcome, openedAt: at(opened), closedAt: closed === null ? null : at(closed), netPnl });

  it("counts the entries of this session, the losses in a row and the day's result", () => {
    const list = [trade(-400, -390, 5_000_000n, "win"), trade(-90, -80, -1_000_000n, "loss"), trade(-60, -50, 0n, "breakeven"), trade(-30, -20, -2_000_000n, "loss"), trade(-5, null, 0n, null)];
    expect(sessionState(list, 120, at(0))).toEqual({ tradesThisSession: 4, openPositions: 1, consecutiveLosses: 2, lastLossClosedAt: at(-20).toISOString(), dayNetSol: "0.002" });
    expect(sessionState(list, 120, at(115))).toMatchObject({ tradesThisSession: 0 });
    expect(sessionState(list.slice(0, 1), 120, at(0))).toMatchObject({ consecutiveLosses: 0, lastLossClosedAt: null });
  });
});

describe("captures", () => {
  it("need a wallet, and wait for the trade they belong to", async () => {
    expect(await call(captures, "POST", { captures: [capture()] })).toEqual({ status: 409, body: { error: "no_wallet" } });
    getDb().insert(setups).values({ name: "narrative" }).run();
    saveWallet({ address: WALLET, from: null });
    const sent = [capture(), capture({ clientCaptureId: "cap-2", capturedAt: "2026-01-05T09:00:00.000Z" })];
    expect((await call(captures, "POST", { captures: sent })).body).toEqual({ accepted: ["cap-1", "cap-2"] });
    expect(getDb().select().from(solanaCaptures).all()).toMatchObject([{ positionKey: null, typedAmount: 60_000_000n, stats: { somethingNew: 3 } }, { positionKey: null }]);
    await sync();
    const keys = getDb().select().from(solanaCaptures).all().map((row) => row.positionKey);
    expect(keys).toEqual([getDb().select().from(trades).where(eq(trades.id, theTrade().id)).get()!.positionKey, null]);
    expect(theTrade().setup).toMatchObject({ name: "narrative" });
  });

  it("are stored once, and only take a better recap", async () => {
    saveWallet({ address: WALLET, from: null });
    await call(captures, "POST", { captures: [capture()] });
    await call(captures, "POST", { captures: [capture({ decisionMs: 1, recap: { sizeSol: 0.06, closedAt: "2026-01-05T11:00:00.000Z" }, path: [[0, 1], [5, 2]] })] });
    await call(captures, "POST", { captures: [capture({ recap: { sizeSol: 0.06, heldMs: 1, peakPct: 2 } })] });
    expect(getDb().select().from(solanaCaptures).all()).toMatchObject([{ decisionMs: 4200, recap: { closedAt: "2026-01-05T11:00:00.000Z" }, pricePath: [[0, 1], [5, 2]] }]);
    expect(getDb().select().from(activityLog).all()).toHaveLength(1);
    const wrong = await call(captures, "POST", { captures: [capture({ clientCaptureId: "cap-3" }), capture({ clientCaptureId: "cap-4", mint: "nope" })] });
    expect(wrong).toMatchObject({ status: 400, body: { error: "invalid", issues: [{ path: "captures.1.mint" }] } });
    expect(getDb().select().from(solanaCaptures).all()).toHaveLength(1);
  });

  it("put their screenshot on the trade, wherever a rebuild leaves it", async () => {
    saveWallet({ address: WALLET, from: null });
    expect(await call(screenshotUrl, "POST", { clientCaptureId: "cap-1" })).toEqual({ status: 404, body: { error: "unknown_capture" } });
    await call(captures, "POST", { captures: [capture()] });
    const send = async (colour: string) => {
      const { signedUrl } = (await call(screenshotUrl, "POST", { clientCaptureId: "cap-1" })).body;
      const body = await sharp({ create: { width: 40, height: 30, channels: 3, background: colour } }).webp().toBuffer();
      expect((await upload(new Request(signedUrl, { method: "PUT", body: new Uint8Array(body) }))).status).toBe(200);
    };
    await send("#111111");
    await sync();
    expect(theTrade().screenshots).toMatchObject([{ note: "Taken by the extension at the buy", width: 40 }]);
    const [{ key }] = theTrade().screenshots;
    await send("#eeeeee");
    expect(theTrade().screenshots).toHaveLength(1);
    expect(theTrade().screenshots[0].key).not.toBe(key);
    rebuildAll();
    expect(theTrade().screenshots).toHaveLength(1);

    // Deleted by Egor, it doesn't come back.
    removeScreenshot(theTrade().screenshots[0].id);
    rebuildAll();
    expect(theTrade().screenshots).toEqual([]);
    deleteTrade(theTrade().id);
    expect(getDb().select().from(solanaCaptures).all()).toMatchObject([{ positionKey: null, shotKey: null }]);
  });
});

describe("passed tokens", () => {
  it("are kept once each", async () => {
    const pass = { clientPassId: "p1", mint: CLOSED.mint, passedAt: "2026-01-05T10:00:00.000Z", strategy: null, stats: { badge: "fail" } };
    expect((await call(passes, "POST", { passes: [pass, pass] })).body).toEqual({ accepted: ["p1"] });
    expect((await call(passes, "POST", { passes: [pass] })).body).toEqual({ accepted: ["p1"] });
    expect(getDb().select().from(solanaPasses).all()).toHaveLength(1);
  });
});
