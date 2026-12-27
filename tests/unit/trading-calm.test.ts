import { describe, expect, it } from "vitest";
import { z } from "zod";
import { calmFields, calmOf, CALM_SETTINGS_OFF, DEFAULT_CALM, DEFAULT_CALM_SETTINGS, dayRules, dayRulesWords, isPlannedLoss, losingRun, luckOf, netWithoutBest, normalRun, recentForm, rWithoutBest, saysResult, sizeNote, sizeNoteWords, usualRisk, winRange, type FormTrade } from "@/lib/trading-calm";

const trade = (id: number, over: Partial<FormTrade> = {}): FormTrade => ({ id, net: 1000, r: 1, outcome: "win", rules: "kept", risk: 100, ...over });
const lost = (id: number, over: Partial<FormTrade> = {}) => trade(id, { net: -1000, r: -1, outcome: "loss", ...over });

const CALM_OFF = calmOf(CALM_SETTINGS_OFF);

describe("the settings", () => {
  const all = z.strictObject(calmFields);
  it("take both sets of choices, and one setting at a time", () => {
    expect(all.parse(DEFAULT_CALM_SETTINGS)).toEqual(DEFAULT_CALM_SETTINGS);
    expect(all.parse(CALM_SETTINGS_OFF)).toEqual(CALM_SETTINGS_OFF);
    expect(all.partial().parse({ tradingLuck: false })).toEqual({ tradingLuck: false });
    expect(all.partial().safeParse({ tradingRatesFrom: 15 }).success).toBe(false);
  });
});

describe("words with a result in them", () => {
  it("finds an amount of money, pips or R", () => {
    for (const text of ["You lost $250 on it", "That gave back 1.5R", "Up €1,200.50 by noon", "Closed at −2R", "It made 40 pips", "Down 300 USD", "cost 25 dollars"]) expect(saysResult(null, text), text).toBe(true);
  });
  it("leaves prices, times, counts and percentages", () => {
    for (const text of ["Entry at 6012.25 was late", "Wait until 15:30", "Two of 3 trades broke a rule", "Risk 1% at most", "Read the 5 rules first", "MES 03-27 at 21000"]) expect(saysResult(text, undefined), text).toBe(false);
  });
});

describe("rules", () => {
  it("calls a loss planned only when the rules and the stop held", () => {
    expect(isPlannedLoss({ outcome: "loss", r: -1.04, rules: "kept" })).toBe(true);
    expect(isPlannedLoss({ outcome: "loss", r: -0.4, rules: "kept" })).toBe(true);
    expect(isPlannedLoss({ outcome: "loss", r: -1.5, rules: "kept" })).toBe(false);
    expect(isPlannedLoss({ outcome: "loss", r: -1, rules: "broken" })).toBe(false);
    expect(isPlannedLoss({ outcome: "loss", r: -1, rules: null })).toBe(false);
    expect(isPlannedLoss({ outcome: "loss", r: null, rules: "kept" })).toBe(false);
    expect(isPlannedLoss({ outcome: "win", r: 1, rules: "kept" })).toBe(false);
  });

  it("judges a day by its rules and its maximum", () => {
    const words = (rules: ("kept" | "broken" | null)[], most: number | null = null) => dayRulesWords(dayRules(rules.map((one) => ({ rules: one })), most)!);
    expect(dayRules([], 2)).toBeNull();
    expect(words(["kept", "kept"], 2)).toBe("All rules kept");
    expect(words(["kept"])).toBe("Rules kept");
    expect(words(["kept", "broken", null], 2)).toBe("1 broke a rule, 1 over the maximum, 1 not checked yet");
    expect(dayRules([{ rules: "kept" }, { rules: null }], null)?.verdict).toBe("unchecked");
    // One that is still open can't be checked yet.
    expect(dayRules([{ rules: "kept" }, { rules: null, open: true }], null)).toMatchObject({ unchecked: 0, verdict: "kept" });
    expect(dayRulesWords(dayRules([{ rules: null, open: true }], null)!)).toBe("Still open");
    expect(dayRules([{ rules: "kept" }, { rules: "kept" }], 1)?.verdict).toBe("broken");
  });
});

describe("proportion", () => {
  it("gives the range a win rate is likely in", () => {
    const range = winRange(10, 7)!;
    expect(Math.round(range.low * 100)).toBe(36);
    expect(Math.round(range.high * 100)).toBe(78);
    expect(winRange(0, 0)).toBeNull();
    expect(winRange(5, 0)!.high).toBe(1);
    expect(winRange(0, 5)!.low).toBe(0);
  });

  it("takes the best trade out", () => {
    const curve = [{ name: "A", net: 500 }, { name: "B", net: 9000 }, { name: "C", net: -2000 }];
    expect(netWithoutBest(curve)).toEqual({ name: "B", best: 9000, total: 7500, rest: -1500, carries: true });
    expect(rWithoutBest([{ name: "A", r: 2 }, { name: "B", r: 1 }])).toMatchObject({ name: "A", rest: 1, carries: false });
    expect(netWithoutBest(curve.slice(0, 1))).toBeNull();
    expect(netWithoutBest([{ name: "A", net: -1 }, { name: "B", net: -2 }])).toBeNull();
  });

  it("sorts luck from skill", () => {
    expect(luckOf([])).toBeNull();
    expect(luckOf([{ key: "broken", wins: 3, losses: 1 }])).toEqual({ kept: { won: 0, lost: 0 }, broken: { won: 3, lost: 1 } });
  });

  it("knows which losing run is normal", () => {
    expect(normalRun(10 / 17)).toBe(4);
    expect(normalRun(0.5)).toBe(5);
    expect(normalRun(0.9)).toBeLessThan(3);
    expect(normalRun(1)).toBe(0);
    expect(normalRun(0)).toBe(50);
    expect(losingRun(["loss", "win", "loss", "breakeven", "loss"])).toBe(2);
    expect(losingRun(["loss", "win"])).toBe(0);
  });
});

describe("size", () => {
  it("compares with the middle of the trades before", () => {
    expect(usualRisk(Array(9).fill(100))).toBeNull();
    expect(usualRisk([...Array(10).fill(100), null, 0])).toBe(100);
    expect(usualRisk([...Array(20).fill(900), ...Array(20).fill(100)])).toBe(100);
    expect(sizeNote(160, 100, 50, "win")).toEqual({ times: 1.6, after: "win" });
    expect(sizeNote(149, 100, 50, "win")).toBeNull();
    expect(sizeNote(400, 100, 0, "win")).toBeNull();
    expect(sizeNote(null, 100, 50, null)).toBeNull();
    expect(sizeNoteWords({ times: 2, after: "loss" })).toBe("Risks 2× your usual, after a loss");
    expect(sizeNoteWords({ times: 1.5, after: null })).toBe("Risks 1.5× your usual");
  });
});

describe("the latest trades", () => {
  it("compares the last ones with those before", () => {
    const before = Array.from({ length: 10 }, (_, i) => lost(i));
    const last = Array.from({ length: 10 }, (_, i) => trade(10 + i, i < 5 ? {} : { rules: null }));
    const { compare, run } = recentForm([...before, ...last], { ...DEFAULT_CALM, compareLast: 10 });
    expect(compare).toEqual({
      size: 10,
      trades: 20,
      before: { avgR: -1, average: -1000, winRate: 0, rules: { kept: 10, marked: 10 } },
      last: { avgR: 1, average: 1000, winRate: 1, rules: { kept: 5, marked: 5 } },
    });
    expect(run).toBeNull();
    expect(recentForm(last, { ...DEFAULT_CALM, compareLast: 10 }).compare).toMatchObject({ trades: 10, last: null, before: null });
  });

  it("shows a run and its measure, and marks a trade that was bigger than usual", () => {
    const trades = [...Array.from({ length: 18 }, (_, i) => trade(i)), lost(18), lost(19, { risk: 200 }), trade(20, { net: null, outcome: null, risk: 150 })];
    const form = recentForm(trades, DEFAULT_CALM);
    expect(form.run).toMatchObject({ losses: 2, normal: 1 });
    expect(form.sizes).toEqual({ 19: { times: 2, after: "loss" }, 20: { times: 1.5, after: "loss" } });
    expect(recentForm(trades.slice(-5), DEFAULT_CALM).run).toEqual({ losses: 2, normal: null });
    expect(recentForm(trades, CALM_OFF)).toEqual({ run: null, compare: null, sizes: {} });
  });
});
