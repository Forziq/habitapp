import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { practiceRules } from "@/lib/practice-rules";
import { enqueueJob, getJob } from "@/server/services/ai-queue";
import { saveNews } from "@/server/services/news";
import * as practice from "@/server/services/practice";
import * as prop from "@/server/services/prop-firms";
import { createPlan } from "@/server/services/trade-plans";
import { commitImport } from "@/server/services/trade-import";
import * as trading from "@/server/services/trading";
import { sizeInput, sizePosition } from "@/server/services/position-size";
import { HARBOUR, LANTERN, MERIDIAN } from "../unit/firms";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

/** A Monday, 09:00 in New York. */
const START = new Date("2026-12-07T14:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  freshDb();
  const { id: userId } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId, tradingMode: "paper" }).run();
  return () => void vi.useRealTimers();
});

const at = (time: string) => vi.setSystemTime(new Date(`${time}Z`));
const setup = (rules = HARBOUR, from?: Date) => practice.setupPractice({ rules: practiceRules.parse(rules), from });
/** A paper trade that closes now, ten minutes after it opened. */
function log(pnl: number, more: Partial<trading.TradeInput> = {}) {
  const now = Date.now();
  return trading.createTrade({ instrument: "MES", direction: "long", entryAt: new Date(now - 600_000).toISOString(), exitAt: new Date(now).toISOString(), entryPrice: "6000", exitPrice: String(6000 + pnl / 5), stopPrice: "5950", size: 1, pnl: String(pnl), ...more });
}
const account = (id: number) => practice.getPracticeAccount(id);

describe("setting up", () => {
  it("creates an account that takes paper trades only, and makes it the default for them", () => {
    const { id } = setup();
    expect(account(id)).toMatchObject({ name: "Harbour 50K", currency: "USD", attempt: { number: 1, state: "running", paid: 150_00 }, room: { left: 2000_00, rule: "drawdown" }, next: null, payout: null });
    expect(log(100).account).toMatchObject({ id, practice: true });
    expect(log(100, { accountId: null }).account).toBeNull();
    expect(log(100, { kind: "live" }).account).toBeNull();
    expect(log(100, { kind: "backtest" }).account).toBeNull();
    // The other market has no account of its own.
    expect(log(1, { source: "forex", instrument: "EURUSD" }).account).toBeNull();
    expect(() => log(100, { kind: "live", accountId: id })).toThrow("only takes paper");
    expect(() => trading.updateTrade({ id: log(1).id, kind: "live" })).toThrow("only takes paper");
    expect(createPlan({ instrument: "MES" }).accountId).toBe(id);
    expect(createPlan({ instrument: "MES", kind: "live" }).accountId).toBeNull();
    expect(account(id).attempt.stage.status).toMatchObject({ counted: 2, profit: 101_00 });
  });

  it("a plan's trade goes to the plan's account", () => {
    setup();
    const plan = createPlan({ instrument: "MES", accountId: null });
    // The plan says nothing, so the default holds.
    expect(log(10, { planId: plan.id }).account?.practice).toBe(true);
    const own = trading.addListItem({ kind: "account", name: "Demo" }).id;
    expect(log(10, { planId: createPlan({ instrument: "MNQ", accountId: own }).id }).account?.id).toBe(own);
  });

  it("an import in Paper mode goes there too", () => {
    const { id } = setup();
    at("2026-12-08T15:00:00");
    commitImport({ csv: "symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp\nMESH7,1,6000,6010,$50.00,12/08/2026 14:31:05,12/08/2026 14:40:10" });
    expect(account(id).attempt.stage.status).toMatchObject({ counted: 1, profit: 50_00 });
  });

  it("refuses rules with gaps or contradictions, and a name that's taken", () => {
    const parsed = practiceRules.parse({ ...HARBOUR, day: { startsAt: "18:00" } });
    expect(() => practice.setupPractice({ rules: parsed, from: undefined })).toThrow(/missing.*time zone/);
    expect(() => setup({ ...HARBOUR, stages: [...HARBOUR.stages].reverse() })).toThrow(/can’t all be true/);
    setup();
    expect(() => setup({ ...HARBOUR, name: "harbour 50k" })).toThrow("already an account");
    expect(() => setup(LANTERN, new Date("2026-12-08T00:00:00Z"))).toThrow("in the future");
  });

  it("real accounts only count live trades", () => {
    const real = trading.addListItem({ kind: "account", name: "Real" }).id;
    prop.savePropRules(real, { firm: "F", stage: "evaluation", size: "50000", target: null, dailyLoss: null, drawdown: "2000", drawdownKind: "static", floorStops: null, consistencyPercent: null, payoutDates: [], startedOn: "2026-12-01", dayStartsAt: "23:00" });
    log(-300, { accountId: real });
    log(-200, { accountId: real, kind: "live" });
    expect(prop.listPropAccounts()[0].status.profit).toBe(-200_00);
    const { id } = setup();
    expect(() => prop.savePropRules(id, { firm: "F" } as prop.PropInput)).toThrow("its own rules");
  });
});

describe("copying the rules to a real account", () => {
  it("makes a new one, with the firm's day in Dublin time, or replaces an existing one's rules", () => {
    const { id } = setup();
    const { accountId } = practice.copyToReal({ id, stage: 0, accountId: null, name: "Harbour live" });
    expect(prop.getTradingAccount(accountId)).toMatchObject({
      name: "Harbour live", practice: false,
      prop: { firm: "Harbour Example", stage: "evaluation", dayStartsAt: "23:00", startedOn: "2026-12-07", rules: { sizeMinor: 50_000_00, targetMinor: 3000_00, dailyLossMinor: null, drawdownMinor: 2000_00, drawdownKind: "end_of_day", floorStopsMinor: 50_100_00, consistencyPercent: 50 } },
    });
    practice.copyToReal({ id, stage: 1, accountId });
    expect(prop.getTradingAccount(accountId).prop).toMatchObject({ stage: "funded", rules: { targetMinor: null, consistencyPercent: null } });
    expect(() => practice.copyToReal({ id, stage: 0, accountId: null, name: "harbour LIVE" })).toThrow("already an account");
    expect(() => practice.copyToReal({ id, stage: 0, accountId: id })).toThrow("its own rules");
    const euro = trading.addListItem({ kind: "account", name: "Euro", currency: "EUR" }).id;
    expect(() => practice.copyToReal({ id, stage: 0, accountId: euro })).toThrow("another market or currency");
  });
});

describe("an attempt", () => {
  it("fails, says why and what it cost, starts again, passes, gets funded and pays out", () => {
    const { id } = setup();
    expect(() => practice.startPractice({ id, what: "attempt", from: undefined })).toThrow("still running");
    at("2026-12-07T15:00:00");
    const lost = log(-2100);
    at("2026-12-07T16:00:00");
    const after = log(500, { accountId: id });
    expect(account(id)).toMatchObject({ room: { left: 0 }, stops: null, again: 90_00, attempt: { state: "failed", endedAt: "2026-12-07T15:00:00.000Z", ended: { rule: "drawdown", over: 100_00, trade: { id: lost.id, name: "MES long" } }, paid: 150_00, days: 1 } });
    expect(trading.getTrade(after.id).notCounted).toBe("ended");
    expect(trading.listTrades({ accountId: id }).trades.map((row) => row.notCounted)).toEqual(["ended", null]);
    // It's over, so new trades don't go there by themselves.
    expect(log(1).account).toBeNull();

    at("2026-12-08T14:00:00");
    // No earlier than the moment the last one ended.
    expect(() => practice.startPractice({ id, what: "attempt", from: new Date("2026-12-07T15:00:00Z") })).toThrow("before the last one ended");
    practice.startPractice({ id, what: "attempt", from: undefined });
    expect(() => practice.startPractice({ id, what: "next_stage", from: undefined })).toThrow("isn’t passed");
    for (const day of ["08", "09", "10"]) {
      at(`2026-12-${day}T15:00:00`);
      log(1000);
    }
    expect(account(id)).toMatchObject({ attempt: { number: 2, state: "passed", endedAt: null }, next: { stage: 1, name: "Funded" } });
    at("2026-12-10T16:00:00");
    expect(trading.getTrade(log(700).id).notCounted).toBe("passed");

    at("2026-12-11T14:00:00");
    practice.startPractice({ id, what: "next_stage", from: undefined });
    expect(account(id)).toMatchObject({ attempt: { state: "running", paid: 220_00, stage: { name: "Funded", status: { balance: 50_000_00 } } }, payout: { most: 0 } });
    expect(() => practice.practicePayout({ id, amount: undefined, commit: true })).toThrow("Nothing can be paid out yet");
    for (const day of ["11", "14", "15", "16", "17"]) {
      at(`2026-12-${day}T15:00:00`);
      log(400);
    }
    const { preview } = practice.practicePayout({ id, amount: undefined, commit: false });
    expect(preview).toMatchObject({ amount: 1000_00, received: 900_00, balance: 51_000_00, room: 900_00, quote: { floorAfter: 50_100_00 } });
    expect(account(id).attempt.received).toBe(0);
    expect(() => practice.practicePayout({ id, amount: 1000_01, commit: true })).toThrow("more than can be paid");
    expect(() => practice.practicePayout({ id, amount: 100_00, commit: true })).toThrow("less than the smallest");
    practice.practicePayout({ id, amount: undefined, commit: true });
    expect(account(id)).toMatchObject({ room: { left: 900_00 }, attempt: { received: 900_00, stage: { status: { balance: 51_000_00, payouts: 1 } } } });
    expect(practice.listAttempts(id)).toMatchObject({ paid: 370_00, received: 900_00, passRate: null, attempts: [{ number: 2 }, { number: 1, state: "failed" }] });
  });

  it("follows its trades while it runs, and keeps a result something came after", () => {
    const { id } = setup();
    at("2026-12-07T15:00:00");
    const lost = log(-2100);
    expect(account(id).attempt.state).toBe("failed");
    // It was typed wrong: the attempt goes on.
    trading.updateTrade({ id: lost.id, pnl: "-210", exitPrice: "5958" });
    expect(account(id).attempt.state).toBe("running");
    trading.updateTrade({ id: lost.id, pnl: "-2100", exitPrice: "5580" });
    at("2026-12-08T14:00:00");
    practice.startPractice({ id, what: "attempt", from: undefined });
    const first = () => practice.listAttempts(id).attempts[1];
    expect(first()).toMatchObject({ state: "failed", stage: { changed: false } });
    trading.updateTrade({ id: lost.id, lesson: "Smaller size." });
    expect(first().stage.changed).toBe(false);
    trading.updateTrade({ id: lost.id, pnl: "-210", exitPrice: "5958" });
    expect(first()).toMatchObject({ state: "failed", stage: { changed: true, status: { balance: 47_900_00 } } });
    trading.deleteTrade(lost.id);
    expect(first()).toMatchObject({ state: "failed", stage: { changed: true } });
  });

  it("can start earlier than now, and be stopped", () => {
    at("2026-12-07T15:00:00");
    log(300);
    at("2026-12-08T15:00:00");
    const { id } = setup(HARBOUR, new Date("2026-12-07T00:00:00Z"));
    expect(account(id).attempt.stage.status.counted).toBe(0);
    trading.updateTrade({ id: log(100, { accountId: null }).id, accountId: id });
    expect(account(id).attempt.stage.status).toMatchObject({ counted: 1 });
    practice.stopAttempt(id);
    expect(account(id)).toMatchObject({ attempt: { state: "stopped", endedAt: "2026-12-08T15:00:00.000Z" }, stops: null });
    expect(() => practice.stopAttempt(id)).toThrow("over already");
    at("2026-12-08T16:00:00");
    expect(trading.getTrade(log(100, { accountId: id }).id).notCounted).toBe("ended");
  });

  it("new rules count from the next attempt, unless they fix this one", () => {
    const { id } = setup();
    const strict = practiceRules.parse({ ...HARBOUR, stages: [{ ...HARBOUR.stages[0], target: { money: 4000 } }, HARBOUR.stages[1]] });
    expect(practice.updateRules({ id, rules: strict, thisAttempt: false })).toMatchObject({ newer: { version: 2 }, attempt: { version: 1, stage: { status: { target: { goal: 3000_00 } } } } });
    expect(practice.updateRules({ id, rules: strict, thisAttempt: true })).toMatchObject({ newer: null, attempt: { version: 2, stage: { status: { target: { goal: 4000_00 } } } } });
    expect(() => practice.updateRules({ id, rules: practiceRules.parse({ ...LANTERN, currency: "EUR" }), thisAttempt: false })).toThrow("keeps its market and currency");
    // Renaming goes with the rules.
    expect(practice.updateRules({ id, rules: { ...strict, name: "Harbour again" }, thisAttempt: false }).name).toBe("Harbour again");
  });

  it("pauses until the firm's next day, and says how many full losses fit", () => {
    const { id } = setup(LANTERN);
    at("2026-12-07T15:00:00");
    log(-500, { worstPrice: "5890", bestPrice: "6000" });
    getDb().update(settings).set({ positionSizing: { currency: "USD", balance: null, riskIn: "amount", risk: "240", ounces: "100" } }).run();
    expect(account(id)).toMatchObject({ room: { left: 500_00, rule: "daily_loss" }, stops: { risk: 240_00, today: 2, floor: 6 }, pausedUntil: null });
    log(-500, { worstPrice: "5890", bestPrice: "6000" });
    expect(account(id)).toMatchObject({ attempt: { state: "paused" }, room: { left: 0 }, pausedUntil: "2026-12-07T23:00:00.000Z" });
    expect(trading.getTrade(log(50).id)).toMatchObject({ notCounted: "paused", wantsRange: true });
    at("2026-12-07T23:00:00");
    expect(account(id)).toMatchObject({ attempt: { state: "running" }, room: { left: 1000_00 } });
    expect(practice.practiceToday()).toHaveLength(1);
  });

  it("wants prices that can be true", () => {
    setup(LANTERN);
    expect(() => log(50, { worstPrice: "6001" })).toThrow("worst price");
    expect(() => log(50, { bestPrice: "6005" })).toThrow("best price");
    expect(() => log(-50, { direction: "short", exitPrice: "6010", worstPrice: "6005" })).toThrow("worst price");
  });

  it("checks news only when that week's calendar was here", () => {
    const { id } = setup(MERIDIAN);
    getDb().run("update practice_stages set stage = 2");
    const eur = { source: "forex", instrument: "EURUSD", entryPrice: "1.1", exitPrice: "1.101", stopPrice: "1.09", worstPrice: "1.1", bestPrice: "1.101", pnl: "100" } as const;
    at("2026-12-07T15:01:00");
    log(100, eur);
    expect(account(id).attempt.stage.status.breaks).toEqual([]);
    saveNews([{ title: "Big Number", country: "USD", date: "2026-12-07T10:00:00-05:00", impact: "High", forecast: "", previous: "" }]);
    expect(account(id).attempt.stage.status.breaks).toMatchObject([{ rule: "news", does: "warn" }]);
  });
});

describe("Claude", () => {
  const rules = { ...HARBOUR };

  it("previews the rules, asks for what's missing, then sets it up over MCP", async () => {
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: Record<string, unknown>) => {
      const answer = await client.callTool({ name, arguments: args });
      const text = (answer.content as { text: string }[])[0].text;
      return answer.isError ? { error: text } : JSON.parse(text);
    };
    const gaps = await call("setup_practice_account", { rules: { ...rules, day: {} } });
    expect(gaps).toMatchObject({ saved: false, account: null, review: { missing: ["When does the firm’s day start?", "In which time zone is that?"], contradictions: [] } });
    expect((await call("setup_practice_account", { rules: { ...rules, day: {} }, commit: true })).error).toMatch(/missing/);
    expect(practice.listPracticeAccounts()).toEqual([]);
    const made = await call("setup_practice_account", { rules, commit: true });
    expect(made).toMatchObject({ saved: true, account: { practice: true, firm: "Harbour Example", attempt: { number: 1, stage: "Evaluation", state: "running", feesPaid: "150.00" }, roomToday: { left: "2000.00" } } });
    const id = made.account.accountId;
    expect(await call("get_prop_status", {})).toMatchObject({ accounts: [{ accountId: id, practice: true, fullLossesLeft: { risk: "500.00", today: 3, toFloor: 3 } }] });
    expect(await call("list_practice_attempts", { id })).toMatchObject({ rules: { firm: "Harbour Example" }, attempts: [{ number: 1, state: "running", endedBy: null }], feesPaid: "150.00" });
    expect((await call("request_practice_payout", { id })).error).toMatch(/no payouts in this stage/);
    expect((await call("start_practice_attempt", { id, what: "next_stage" })).error).toMatch(/isn’t passed/);
    expect(await call("update_practice_rules", { id, rules: { ...rules, reminders: ["No bots."] }, commit: true })).toMatchObject({ saved: true, account: { reminders: [] } });
    expect(getDb().select().from(activityLog).all().filter((row) => row.entity === "practice").at(-1)).toMatchObject({ action: "update", entityId: id, summary: "Changed the rules of “Harbour 50K”" });
  });

  it("does the same over REST, and stays out while trading is switched off for it", async () => {
    const token = newToken("write");
    expect((await rest("POST", "/trading/practice-accounts", { token, body: { rules, commit: true } })).body.saved).toBe(true);
    expect((await rest("POST", "/trading/practice-accounts", { token: newToken("read"), body: { rules } })).status).toBe(403);
    getDb().update(settings).set({ claudeModulesOff: ["trading"] }).run();
    const client = await mcpClient(token);
    expect((await client.callTool({ name: "setup_practice_account", arguments: { rules } })).isError).toBe(true);
  });

  it("sees what a trade and a day did to the account in their reviews", () => {
    const { id } = setup(LANTERN);
    at("2026-12-07T15:00:00");
    const [first, second] = [log(-300, { worstPrice: "5930", bestPrice: "6000" }), (at("2026-12-07T15:30:00"), log(-350, { worstPrice: "5930", bestPrice: "6000" }))];
    const job = getJob(enqueueJob("review_trade", second.id).id);
    expect(job.practice).toMatchObject([{ account: { id, name: "Lantern 50K" }, stage: "Evaluation", before: { leftToday: 700_00 }, after: { leftToday: 350_00 }, broke: [] }]);
    expect(practice.practiceOver([first.id, second.id])).toMatchObject([{ before: { leftToday: 1000_00 }, after: { leftToday: 350_00, balance: 49_350_00 } }]);
    expect(getJob(enqueueJob("review_trade", log(10, { accountId: null }).id).id).practice).toEqual([]);
  });

  it("position size says what a full stop does to the account", () => {
    setup(MERIDIAN);
    const size = (riskAmount: string) => sizePosition(sizeInput.parse({ instrument: "EURUSD", entryPrice: "1.1", stopPrice: "1.09", currency: "USD", riskAmount })).practice;
    expect(size("1000")).toEqual({ account: "Meridian 100K", effect: { does: "leaves", left: 4000 } });
    expect(size("5000")).toMatchObject({ effect: { does: "ends" } });
    getDb().update(settings).set({ tradingMode: "live" }).run();
    expect(size("1000")).toBeNull();
  });
});
