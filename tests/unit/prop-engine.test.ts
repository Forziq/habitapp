import { describe, expect, it } from "vitest";
import { afterFullStop, attemptFees, dayWindow, lossesLeft, monthsLater, payoutQuote, replayStage, type EnginePayout, type EngineTrade, type StageStatus } from "@/lib/prop-engine";
import { cannotCheck, contradictions, openQuestions, practiceRules, rulesInWords, stageRules, type PracticeRulesInput } from "@/lib/practice-rules";
import { formToRules, rulesToForm } from "@/lib/practice-form";
import { propDay } from "@/lib/prop-firm";
import { lossAtStop, moneyAt } from "@/lib/trade-money";
import { HARBOUR, LANTERN, MERIDIAN } from "./firms";

let id = 0;
type Extra = Partial<Omit<EngineTrade, "id" | "worst" | "best" | "risk">> & { entry?: string; worst?: number; best?: number; risk?: number };

/** Plays trades of one firm: closing times in UTC, amounts in whole units. */
function firm(input: PracticeRulesInput, stage = 0, change: (rules: ReturnType<typeof stageRules>) => void = () => {}) {
  const rules = practiceRules.parse(input);
  const zone = { startsAt: rules.day.startsAt!, timeZone: rules.day.timeZone! };
  const dayOf = (at: number) => propDay(new Date(at), zone.startsAt, zone.timeZone);
  const minor = (value: number | undefined) => (value === undefined ? null : Math.round(value * 100));
  const trade = (exit: string, net: number, { entry, worst, best, risk, ...more }: Extra = {}): EngineTrade => {
    const at = Date.parse(`${exit}Z`);
    const entryAt = entry ? Date.parse(`${entry}Z`) : at - 600_000;
    return { id: ++id, at, entryAt, day: dayOf(at), openDay: dayOf(entryAt), net: minor(net)!, worst: minor(worst), best: minor(best), risk: minor(risk), size: 1, hasStop: true, news: [], ...more };
  };
  const stageOf = stageRules(rules, stage);
  change(stageOf);
  const play = (trades: EngineTrade[], now: string, more: { payouts?: EnginePayout[]; from?: string } = {}) =>
    replayStage({ rules: stageOf, startDay: more.from ?? "2026-12-07", today: dayOf(Date.parse(`${now}Z`)), trades, payouts: more.payouts, day: zone });
  const payout = (at: string, amount: number): EnginePayout => ({ id: ++id, at: Date.parse(`${at}Z`), day: dayOf(Date.parse(`${at}Z`)), amount: amount * 100 });
  return { trade, play, payout, rules: stageOf };
}
/** Trading days of one week, closed at 15:00 UTC (10:00 in New York). */
const [mon, tue, wed, thu, fri] = ["07", "08", "09", "10", "11"].map((day) => `2026-12-${day}T15:00:00`);
const WEEK = [mon, tue, wed, thu, fri];
const money = (status: StageStatus) => ({ balance: status.balance / 100, floor: status.drawdown.floor / 100, left: status.drawdown.left / 100 });

describe("Harbour: the floor follows the end of day, best day 50%", () => {
  const evaluation = firm(HARBOUR);
  const funded = firm(HARBOUR, 1);

  it("passes when the target is made and no day made more than half of it", () => {
    const trades = [evaluation.trade(mon, 1500), evaluation.trade(tue, -300), evaluation.trade(wed, 1000), evaluation.trade(thu, 800), evaluation.trade(fri, 400)];
    const status = evaluation.play(trades, fri);
    expect(status).toMatchObject({ state: "passed", profit: 3000_00, daysTraded: 4, counted: 4, passed: { day: "2026-12-10", tradeId: trades[3].id }, notCounted: [{ id: trades[4].id, why: "passed" }] });
  });

  it("holds passing back while the best day is too big, and says what evens it out", () => {
    const early = [evaluation.trade(mon, 2000), evaluation.trade(tue, 1000)];
    expect(evaluation.play(early, tue)).toMatchObject({ state: "running", target: { left: 0 }, blockers: [{ what: "best_day", share: 66.7, limit: 50, profitNeeded: 4000_00 }] });
    expect(evaluation.play([...early, evaluation.trade(wed, 1000)], wed)).toMatchObject({ state: "passed", blockers: [] });
  });

  it("raises the floor only once the day is over, and stops it at the start + $100", () => {
    const won = [evaluation.trade(mon, 1200)];
    expect(money(evaluation.play(won, mon))).toEqual({ balance: 51_200, floor: 48_000, left: 3200 });
    expect(money(evaluation.play(won, tue))).toEqual({ balance: 51_200, floor: 49_200, left: 2000 });
    expect(money(evaluation.play([evaluation.trade(mon, 2500)], tue))).toEqual({ balance: 52_500, floor: 50_100, left: 2400 });
  });

  it("fails exactly on the floor, and says by which trade and how far", () => {
    const [win, on] = [evaluation.trade(mon, 1000), evaluation.trade(tue, -2000)];
    expect(evaluation.play([win, on], tue)).toMatchObject({ state: "failed", ended: { rule: "drawdown", tradeId: on.id, over: 0, day: "2026-12-08" } });
    const past = evaluation.trade(tue, -2150);
    const after = evaluation.trade(wed, 5000);
    expect(evaluation.play([win, past, after], wed)).toMatchObject({ state: "failed", balance: 48_850_00, ended: { over: 150_00 }, notCounted: [{ id: after.id, why: "ended" }] });
    expect(evaluation.play([win, evaluation.trade(tue, -1999.99)], tue).state).toBe("running");
  });

  it("funded: five winning days open a payout of half the profit, up to the cap", () => {
    const days = WEEK.map((at) => funded.trade(at, 300));
    const four = funded.play(days.slice(0, 4), fri);
    expect(payoutQuote(funded.rules, four)).toMatchObject({ most: 0, blockers: [{ what: "winning_days", left: 1, profit: 150_00 }] });
    const five = funded.play(days, fri);
    expect(five).toMatchObject({ state: "running", target: null, cycle: { winningDays: 5, profit: 1500_00 } });
    expect(payoutQuote(funded.rules, five)).toEqual({ most: 750_00, least: 250_00, split: 90, blockers: [], floorAfter: 50_100_00 });
    // A day under the amount doesn't count, and the cap holds.
    expect(payoutQuote(funded.rules, funded.play([...days.slice(0, 4), funded.trade(fri, 149)], fri))!.blockers).toHaveLength(1);
    expect(payoutQuote(funded.rules, funded.play(WEEK.map((at) => funded.trade(at, 1500)), fri))!.most).toBe(2000_00);
  });

  it("a payout lowers the balance, moves the floor to its stop and starts the count again", () => {
    const days = WEEK.map((at) => funded.trade(at, 300));
    const paid = funded.play(days, "2026-12-14T15:00:00", { payouts: [funded.payout("2026-12-11T20:00:00", 750)] });
    expect(money(paid)).toEqual({ balance: 50_750, floor: 50_100, left: 650 });
    expect(paid).toMatchObject({ profit: 1500_00, payouts: 1, cycle: { profit: 0, days: 0, winningDays: 0 } });
    expect(payoutQuote(funded.rules, paid)!.blockers[0]).toEqual({ what: "winning_days", left: 5, profit: 150_00 });
    // Closer than one full stop of $700: that one would end it.
    expect(afterFullStop(paid, funded.rules, 700_00)).toEqual({ does: "ends", left: 0 });
    expect(afterFullStop(paid, funded.rules, 250_00)).toEqual({ does: "leaves", left: 400_00 });
    const lost = funded.trade("2026-12-14T16:00:00", -650);
    expect(funded.play([...days, lost], "2026-12-14T17:00:00", { payouts: [funded.payout("2026-12-11T20:00:00", 750)] })).toMatchObject({ state: "failed", ended: { tradeId: lost.id, over: 0 } });
  });

  it("the second payout has its own cap", () => {
    const first = WEEK.map((at) => funded.trade(at, 1500));
    const second = ["14", "15", "16", "17", "18"].map((day) => funded.trade(`2026-12-${day}T15:00:00`, 1500));
    const status = funded.play([...first, ...second], "2026-12-18T18:00:00", { payouts: [funded.payout("2026-12-11T20:00:00", 2000)] });
    expect(payoutQuote(funded.rules, status)!.most).toBe(2500_00);
  });
});

describe("Lantern: open profit counts, the daily limit pauses", () => {
  const { trade, play } = firm(LANTERN);

  it("passes", () => {
    const trades = [trade(mon, 900, { worst: -100, best: 950 }), trade(tue, 900, { worst: 0, best: 900 }), trade(wed, 900, { worst: -50, best: 900 }), trade(thu, 300, { worst: -50, best: 300 })];
    expect(play(trades, thu)).toMatchObject({ state: "passed", passed: { day: "2026-12-10" }, unseen: [], breaks: [] });
  });

  it("fails on the open loss at the worst price, though the trade closed higher", () => {
    // Two days of $900 lost leave $200 above the floor.
    const trades = [trade(mon, -900, { worst: -900, best: 0 }), trade(tue, -900, { worst: -900, best: 0 }), trade(wed, 100, { worst: -210, best: 150 })];
    expect(play(trades, wed)).toMatchObject({ state: "failed", balance: 48_300_00, ended: { rule: "drawdown", tradeId: trades[2].id, openLoss: true, over: 10_00 } });
  });

  it("checks the worst price first, then raises the floor by the best, then checks the exit", () => {
    // The best price lifts the floor to 49,500: closing at 49,400 is under it, though the floor before was 48,000.
    const gaveBack = trade(mon, -600, { worst: -600, best: 1500 });
    expect(play([gaveBack], mon)).toMatchObject({ state: "failed", ended: { rule: "drawdown", openLoss: false, over: 100_00 } });
    // The same worst price, looked at against the floor before the trade, is fine.
    expect(play([trade(mon, 0, { worst: -600, best: 1500 })], mon)).toMatchObject({ state: "running", drawdown: { floor: 49_500_00, left: 500_00 } });
  });

  it("goes by the result without the worst price, and says so", () => {
    const blind = trade(mon, -500);
    const status = play([blind, trade(tue, 100, { worst: -20, best: 120 })], tue);
    expect(status).toMatchObject({ state: "running", unseen: [blind.id] });
    // A half known one, too: the floor follows the best price.
    expect(play([trade(mon, -500, { worst: -500 })], mon).unseen).toHaveLength(1);
  });

  it("pauses at the daily limit until the firm's next day, which starts at 18:00 in New York", () => {
    const lost = trade(mon, -1000, { worst: -1000, best: 0 });
    // 22:59 UTC is 17:59 there, 23:00 the next day.
    const sameDay = trade("2026-12-07T22:59:00", 400, { worst: 0, best: 400, entry: "2026-12-07T16:00:00" });
    const nextDay = trade("2026-12-07T23:20:00", 200, { worst: 0, best: 200 });
    const paused = play([lost, sameDay], "2026-12-07T22:59:30");
    expect(paused).toMatchObject({ state: "paused", daily: { left: 0 }, pause: { rule: "daily_loss" }, notCounted: [{ id: sameDay.id, why: "paused" }] });
    expect(play([lost, sameDay, nextDay], "2026-12-07T23:30:00")).toMatchObject({ state: "running", pause: null, balance: 49_200_00, counted: 2, today: 200_00, daily: { left: 1200_00 } });
  });

  it("a daily pause that also reaches the floor ends it", () => {
    const trades = [trade(mon, -900, { worst: -900, best: 0 }), trade(tue, -100, { worst: -100, best: 0 }), trade(wed, -1000, { worst: -1000, best: 0 })];
    const status = play(trades, wed);
    expect(status).toMatchObject({ state: "failed", ended: { rule: "drawdown", over: 0 }, pause: null });
    // Both rules it broke are kept, the one that ended it first.
    expect(status.breaks.map((one) => one.rule)).toEqual(["drawdown", "daily_loss"]);
  });

  it("the size plan follows the last end of day, and only warns", () => {
    const big = (at: string, net: number, size: number) => trade(at, net, { size, worst: 0, best: net });
    const trades = [big(mon, 1600, 2), big("2026-12-07T16:00:00", 10, 3), big(tue, 10, 3), big(tue, 10, 4)];
    expect(play(trades, tue)).toMatchObject({ state: "running", sizeNow: 3, breaks: [{ rule: "size", does: "warn", tradeId: trades[1].id }, { rule: "size", tradeId: trades[3].id }] });
  });

  it("has to be flat by 15:10 in Chicago, in winter and in summer", () => {
    const seen = { worst: 0, best: 10 };
    const at = (entry: string, exit: string) => play([trade(exit, 10, { entry, ...seen })], exit, { from: exit.slice(0, 10) });
    expect(at("2026-12-07T20:00:00", "2026-12-07T21:10:00").state).toBe("running");
    expect(at("2026-12-07T20:00:00", "2026-12-07T21:10:01")).toMatchObject({ state: "failed", ended: { rule: "flat_by" } });
    // In summer the same moment there is an hour earlier in UTC.
    expect(at("2026-07-06T19:00:00", "2026-07-06T20:10:00").state).toBe("running");
    expect(at("2026-07-06T19:00:00", "2026-07-06T20:30:00").state).toBe("failed");
    // Opened again before the next day starts, and right after it did.
    expect(at("2026-12-07T21:30:00", "2026-12-07T21:40:00").state).toBe("failed");
    expect(at("2026-12-07T23:00:00", "2026-12-07T23:40:00").state).toBe("running");
  });

  it("notices trades that were open at once", () => {
    const seen = { worst: 0, best: 10 };
    expect(play([trade(mon, 10, seen), trade("2026-12-07T15:05:00", 10, { ...seen, entry: "2026-12-07T14:58:00" })], mon).overlapped).toBe(true);
    expect(play([trade(mon, 10, seen), trade("2026-12-07T15:20:00", 10, seen)], mon).overlapped).toBe(false);
  });
});

describe("Meridian: fixed floor, two evaluations, a funded stage", () => {
  const first = firm(MERIDIAN);
  const second = firm(MERIDIAN, 1);
  const funded = firm(MERIDIAN, 2);
  const seen = { worst: -100, best: 100 };

  it("needs four trading days before the target counts", () => {
    const trades = [first.trade(mon, 6000, seen), first.trade(tue, 4000, seen), first.trade(wed, 100, seen)];
    expect(first.play(trades, wed)).toMatchObject({ state: "running", target: { left: 0 }, blockers: [{ what: "days", left: 1 }] });
    expect(first.play([...trades, first.trade(thu, 1, seen)], thu)).toMatchObject({ state: "passed" });
  });

  it("the second stage starts from the full size with a target of 5%", () => {
    expect(second.play([], mon)).toMatchObject({ balance: 100_000_00, target: { goal: 5000_00 }, drawdown: { floor: 90_000_00 } });
    expect(second.play(WEEK.slice(0, 4).map((at) => second.trade(at, 1250, seen)), thu).state).toBe("passed");
  });

  it("the daily limit counts open losses and ends it", () => {
    const trades = [first.trade(mon, -2000, { worst: -2000 }), first.trade("2026-12-07T16:00:00", 500, { worst: -3000 })];
    expect(first.play(trades, mon)).toMatchObject({ state: "failed", ended: { rule: "daily_loss", openLoss: true, over: 0, tradeId: trades[1].id }, drawdown: { floor: 90_000_00 } });
    // The next firm's day starts at midnight in Prague, 23:00 UTC.
    expect(first.play([trades[0], first.trade("2026-12-07T23:10:00", 500, { worst: -3000 })], tue).state).toBe("running");
  });

  it("one trade that breaks two rules fails once, on the maximum loss", () => {
    const crash = first.trade(mon, -10_500, { worst: -10_500 });
    const status = first.play([crash], mon);
    expect(status.ended).toMatchObject({ rule: "drawdown", over: 500_00 });
    expect(status.breaks.map((one) => one.rule)).toEqual(["drawdown", "daily_loss"]);
  });

  it("funded: warns about a trade two minutes from news, and pays out after four days", () => {
    const event = Date.parse("2026-12-09T14:58:00Z");
    const [near, clear, unknown] = [
      funded.trade(wed, 500, { ...seen, entry: "2026-12-09T14:00:00", news: [event] }),
      funded.trade("2026-12-09T15:00:01", 500, { ...seen, entry: "2026-12-09T14:00:00", news: [event] }),
      funded.trade(thu, 500, { ...seen, news: null }),
    ];
    const status = funded.play([funded.trade(mon, 500, seen), funded.trade(tue, 500, seen), near, clear, unknown], thu);
    expect(status).toMatchObject({ state: "running", breaks: [{ rule: "news", does: "warn", tradeId: near.id }] });
    expect(payoutQuote(funded.rules, status)).toMatchObject({ most: 2500_00, split: 80, blockers: [], floorAfter: 90_000_00 });
    expect(payoutQuote(funded.rules, funded.play([funded.trade(mon, -500, seen)], mon))!.blockers).toEqual([{ what: "days", left: 3 }, { what: "profit" }]);
  });

  it("holding is a different news rule from opening and closing", () => {
    const holding = firm(MERIDIAN, 2, (rules) => void (rules.news!.holding = true));
    const through = { ...seen, entry: "2026-12-09T14:00:00", news: [Date.parse("2026-12-09T14:30:00Z")] };
    expect(holding.play([holding.trade(wed, 10, through)], wed).breaks).toHaveLength(1);
    expect(funded.play([funded.trade(wed, 10, through)], wed).breaks).toHaveLength(0);
  });
});

describe("days and times", () => {
  it("puts trades around the firm's midnight on the right day, over both clock changes", () => {
    const day = (at: string) => propDay(new Date(at), "18:00", "America/New_York");
    expect([day("2026-12-07T22:59:59Z"), day("2026-12-07T23:00:00Z")]).toEqual(["2026-12-07", "2026-12-08"]);
    // America changes on 8 March and 1 November 2026, weeks before and after Europe.
    expect([day("2026-03-07T22:59:00Z"), day("2026-03-08T21:59:00Z"), day("2026-03-08T22:00:00Z")]).toEqual(["2026-03-07", "2026-03-08", "2026-03-09"]);
    expect([day("2026-10-30T22:00:00Z"), day("2026-11-01T22:59:00Z"), day("2026-11-01T23:00:00Z")]).toEqual(["2026-10-31", "2026-11-01", "2026-11-02"]);
    const hours = (of: string, startsAt: string, zone: string) => (dayWindow(of, startsAt, zone).to - dayWindow(of, startsAt, zone).from) / 3_600_000;
    expect([hours("2026-03-08", "18:00", "America/New_York"), hours("2026-11-01", "18:00", "America/New_York"), hours("2026-03-29", "00:00", "Europe/Prague"), hours("2026-10-25", "00:00", "Europe/Prague")]).toEqual([23, 25, 23, 25]);
  });

  it("a trade held over the day's start counts on the day it closed", () => {
    const { trade, play } = firm(MERIDIAN);
    const held = trade("2026-12-08T09:00:00", -4000, { entry: "2026-12-07T20:00:00", worst: -4000 });
    expect(play([trade(mon, -2000, { worst: -2000 }), held], tue)).toMatchObject({ state: "running", today: -4000_00, daily: { left: 1000_00 } });
  });

  const conduct = (change: Parameters<typeof firm>[2]) => firm(HARBOUR, 0, change);

  it("overnight and weekend rules look at the firm's days", () => {
    const { trade, play } = conduct((rules) => Object.assign(rules, { overnight: { onBreak: "warn" }, weekend: { onBreak: "end" } }));
    const overnight = trade(tue, 10, { entry: "2026-12-07T20:00:00" });
    expect(play([overnight], tue)).toMatchObject({ state: "running", breaks: [{ rule: "overnight" }] });
    const weekend = trade("2026-12-14T15:00:00", 10, { entry: "2026-12-11T20:00:00" });
    expect(play([weekend], "2026-12-14T16:00:00")).toMatchObject({ state: "failed", ended: { rule: "weekend" } });
    // An entry nobody knows the time of can't have been held over anything.
    expect(play([{ ...overnight, entryAt: null, openDay: null }], tue).breaks).toEqual([]);
  });

  it("a stop, the risk and the shortest time in a trade", () => {
    const { trade, play } = conduct((rules) => Object.assign(rules, { stop: { onBreak: "warn" }, risk: { most: 250_00, onBreak: "pause" }, shortest: { seconds: 60, onBreak: "warn" } }));
    const status = play([trade(mon, 10, { hasStop: false }), trade(mon, 10, { risk: 250 }), trade(mon, 10, { entry: "2026-12-07T14:59:30" }), trade(mon, 10, { risk: 300 }), trade(mon, 10)], mon);
    expect(status.breaks.map(({ rule, over }) => [rule, over])).toEqual([["stop", null], ["shortest", null], ["risk", 50_00]]);
    expect(status).toMatchObject({ state: "paused", pause: { rule: "risk" }, counted: 4 });
  });

  it("the time limit and too long without a trade end it by themselves", () => {
    const { trade, play } = conduct((rules) => Object.assign(rules, { timeLimit: { days: 10, onBreak: "end" }, gap: { days: 3, onBreak: "end" } }));
    const trades = [trade(mon, 10), trade(fri, 10)];
    // Tuesday, Wednesday and Thursday without a trade are three.
    expect(play(trades, fri).state).toBe("running");
    expect(play(trades, "2026-12-15T15:00:00").state).toBe("running");
    const busy = [...trades, trade("2026-12-14T15:00:00", 10), trade("2026-12-16T15:00:00", 10)];
    expect(play(busy, "2026-12-16T16:00:00").state).toBe("running");
    expect(play(busy, "2026-12-17T16:00:00")).toMatchObject({ state: "failed", ended: { rule: "time_limit", day: "2026-12-17", tradeId: null } });
    expect(play([trades[0]], "2026-12-12T15:00:00")).toMatchObject({ state: "failed", ended: { rule: "gap", day: "2026-12-12" } });
  });

  it("a share of the day's opening balance moves with the balance", () => {
    const { trade, play } = firm(MERIDIAN, 0, (rules) => void (rules.dailyLoss!.percentOfOpen = 5));
    expect(play([trade(mon, 8000, { worst: 0 })], tue).daily).toEqual({ limit: 5400_00, left: 5400_00 });
  });
});

describe("changes later", () => {
  it("a running stage is worked out again: without the trade that ended it, it goes on", () => {
    const { trade, play } = firm(HARBOUR);
    const [win, lost, after] = [trade(mon, 500), trade(tue, -2000), trade(wed, 300)];
    expect(play([win, lost, after], wed)).toMatchObject({ state: "failed", counted: 2 });
    expect(play([win, after], wed)).toMatchObject({ state: "running", balance: 50_800_00, counted: 2 });
    expect(play([win, { ...lost, net: -900_00 }, after], wed)).toMatchObject({ state: "running", balance: 49_900_00, counted: 3 });
  });
});

describe("the rules in words", () => {
  const parse = (input: PracticeRulesInput) => practiceRules.parse(input);

  it("has nothing left to ask about three whole sets of rules", () => {
    for (const rules of [HARBOUR, LANTERN, MERIDIAN]) expect([openQuestions(parse(rules)), contradictions(parse(rules))]).toEqual([[], []]);
  });

  it("asks for what changes the result and was left out", () => {
    const bare = parse({ ...HARBOUR, day: {}, stages: [{ kind: "evaluation", maxLoss: { limit: { money: 2000 } }, dailyLoss: { limit: { money: 1000 } }, bestDay: { percent: 40 } }] });
    const asked = openQuestions(bare);
    expect(asked).toHaveLength(9);
    expect(asked.join(" ")).toMatch(/time zone.*fixed.*open profit.*maximum loss is reached.*daily loss.*best day.*profit target/);
  });

  it("finds rules that can't be true together", () => {
    const stage = LANTERN.stages[0];
    const wrong = (change: object) => contradictions(parse({ ...LANTERN, stages: [{ ...stage, ...change }] }));
    expect(wrong({ dailyLoss: { limit: { money: 2500 }, measures: "open", onBreak: "end" } })[0]).toMatch(/can never be reached/);
    expect(wrong({ maxLoss: { ...stage.maxLoss, limit: { percent: 100 } } })[0]).toMatch(/as big as the account/);
    expect(wrong({ payout: { split: 80 } })[0]).toMatch(/no payouts/);
    expect(wrong({ days: { trading: 10, limit: { days: 5, onBreak: "end" } } })[0]).toMatch(/more trading days/);
    expect(contradictions(parse({ ...HARBOUR, stages: [...HARBOUR.stages].reverse() }))[0]).toMatch(/last one/);
  });

  it("says every rule plainly, and what it can't check", () => {
    const [account, evaluation, last] = rulesInWords(parse(HARBOUR));
    expect(account.lines.join(" ")).toContain("Evaluation: $150. Another attempt: $90.");
    expect(evaluation.lines).toContain("Maximum loss: $2,000, the floor follows the best end of day and stops at the start + $100. Only closed trades count; breaking it ends the attempt.");
    expect(last.lines).toContain("Payout: 5 winning days of at least $150, up to 50% of the profit, at least $250, at most $2,000, then $2,500. You keep 90%.");
    expect(cannotCheck(parse(LANTERN))).toEqual(expect.arrayContaining([expect.stringMatching(/worst and best price/), "No copying trades between accounts."]));
  });

  it("refuses a zone that doesn't exist and amounts under a cent", () => {
    expect(practiceRules.safeParse({ ...HARBOUR, day: { startsAt: "18:00", timeZone: "New York" } }).success).toBe(false);
    expect(practiceRules.safeParse({ ...HARBOUR, size: 100.001 }).success).toBe(false);
  });
});

describe("fees and stops", () => {
  const lines = (fees: Parameters<typeof attemptFees>[0], attempt: Partial<Parameters<typeof attemptFees>[1]>) =>
    attemptFees(fees, { first: true, startedOn: "2026-10-31", evaluatedTo: "2026-12-24", fundedOn: null, firstPayoutOn: null, ...attempt }).map(({ kind, date, amount }) => `${kind} ${date} ${amount / 100}`);
  const none = { evaluation: null, reset: null, monthly: null, activation: null, refunded: false };

  it("follow from the rules and the dates", () => {
    expect(lines({ ...none, evaluation: 150, reset: 90, activation: 130 }, { fundedOn: "2026-12-01" })).toEqual(["evaluation 2026-10-31 150", "activation 2026-12-01 130"]);
    expect(lines({ ...none, evaluation: 150, reset: 90 }, { first: false })).toEqual(["reset 2026-10-31 90"]);
    expect(lines({ ...none, evaluation: 150 }, { first: false })).toEqual(["evaluation 2026-10-31 150"]);
    expect(lines({ ...none, monthly: 49 }, {})).toEqual(["monthly 2026-10-31 49", "monthly 2026-11-30 49"]);
    expect(lines({ ...none, monthly: 49, reset: 30 }, { first: false })).toEqual(["reset 2026-10-31 30", "monthly 2026-11-30 49"]);
    expect(lines({ ...none, evaluation: 500, refunded: true }, { firstPayoutOn: "2026-12-20" })).toEqual(["evaluation 2026-10-31 500", "refund 2026-12-20 -500"]);
    expect(monthsLater("2027-01-31", 1)).toBe("2027-02-28");
  });

  it("counts the full losses that still fit", () => {
    expect([lossesLeft(1000_00, 250_00), lossesLeft(1100_00, 250_00), lossesLeft(200_00, 250_00), lossesLeft(0, 250_00)]).toEqual([3, 4, 0, 0]);
  });

  it("knows what a trade is worth at a price", () => {
    const mes = { source: "futures" as const, instrument: "MESH7", direction: "long" as const, entryPrice: "6000", size: "2", currency: "USD" };
    expect(moneyAt(mes, "5990")).toBe(-100_00);
    expect(lossAtStop({ ...mes, stopPrice: "5995" })).toBe(50_00);
    expect(lossAtStop({ ...mes, stopPrice: "6005" })).toBe(0);
    // An unknown contract goes by its own result.
    const odd = { ...mes, instrument: "FDAX", currency: "EUR" };
    expect(moneyAt(odd, "5990")).toBeNull();
    expect(moneyAt({ ...odd, exitPrice: "6010", pnlMinor: 500_00 }, "5990")).toBe(-500_00);
    const pair = { source: "forex" as const, instrument: "EURUSD", direction: "short" as const, entryPrice: "1.1000", size: "1", currency: "USD" };
    expect(moneyAt(pair, "1.1010")).toBe(-100_00);
    expect(moneyAt({ ...pair, currency: "EUR" }, "1.1000")).toBeCloseTo(0);
    expect(moneyAt({ ...pair, instrument: "XAUUSD", entryPrice: "4000" }, "4001")).toBe(-100_00);
    expect(moneyAt({ ...pair, instrument: "GBPJPY" }, "1.2")).toBeNull();
  });
});

describe("the rules form", () => {
  it("gives back the rules it was filled from", () => {
    for (const input of [HARBOUR, LANTERN, MERIDIAN]) {
      const rules = practiceRules.parse(input);
      expect(practiceRules.parse(formToRules(rulesToForm(rules), rules))).toEqual(rules);
    }
  });

  it("reads typed amounts, and leaves a wrong one for the schema to refuse", () => {
    const rules = practiceRules.parse(HARBOUR);
    const form = rulesToForm(rules);
    expect(formToRules({ ...form, size: "$100,000" }, rules).size).toBe(100_000);
    const [evaluation, funded] = form.stages;
    expect(practiceRules.safeParse(formToRules({ ...form, stages: [{ ...evaluation, loss: "lots" }, funded] }, rules)).success).toBe(false);
    expect(formToRules({ ...form, stages: [{ ...evaluation, bestDay: "" }, funded] }, rules).stages[0].bestDay).toBeNull();
  });
});
