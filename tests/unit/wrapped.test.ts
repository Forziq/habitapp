import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/day";
import type { HabitRule } from "@/lib/habits";
import { MIN_GROUP, tradingStats, type StatTrade } from "@/lib/trading";
import { bestMonth, bestSetup, canWrap, lessonThatHeld, longestRun, partOfFigure, runDays, wrappedCards, WRAPPED_CARDS, yearToWrap, type WrappedCard } from "@/lib/wrapped";

const YEAR = { from: "2026-01-01", to: "2026-12-31" };
const TODAY = "2026-12-24";
const daily: HabitRule = { type: "check", target: 1, schedule: "daily", weekdays: 127 };
const row = (from: string, count: number): [string, number][] => Array.from({ length: count }, (_, i) => [addDays(from, i), 1]);

describe("when there is one", () => {
  it("opens the year in December and keeps it until the next December", () => {
    expect(yearToWrap("2026-11-30")).toBe("2025");
    expect(yearToWrap("2026-12-01")).toBe("2026");
    expect(yearToWrap("2027-06-01")).toBe("2026");
  });

  it("knows which periods have come", () => {
    expect(["2026", "2025", "2026-12", "2026-01"].every((period) => canWrap(period, TODAY))).toBe(true);
    expect(["2027", "2027-01", "2026-13", "week", ""].some((period) => canWrap(period, TODAY))).toBe(false);
    expect(canWrap("2026", "2026-11-30")).toBe(false);
  });
});

describe("the longest streak", () => {
  it("finds the longest run with its days", () => {
    const logs = new Map([...row("2026-03-01", 3), ...row("2026-05-03", 41), ...row("2026-12-20", 4)]);
    expect(longestRun(daily, logs, YEAR, TODAY)).toEqual({ length: 41, unit: "day", from: "2026-05-03", to: "2026-06-12" });
  });

  it("counts a run whole when it began earlier, and only up to the end of the time asked about", () => {
    const logs = new Map(row("2025-12-20", 60));
    expect(longestRun(daily, logs, { from: "2026-01-01", to: "2026-01-31" }, TODAY)).toEqual({ length: 43, unit: "day", from: "2025-12-20", to: "2026-01-31" });
    expect(longestRun(daily, logs, { from: "2026-03-01", to: "2026-03-31" }, TODAY)).toBeNull();
  });

  it("goes on over skipped, paused and unscheduled days", () => {
    const logs = new Map([...row("2026-03-02", 2), ...row("2026-03-05", 2), ...row("2026-03-09", 1)]);
    const off = { skipped: new Set(["2026-03-04"]), pauses: [{ from: "2026-03-07", to: "2026-03-08" }] };
    expect(longestRun(daily, logs, YEAR, TODAY, off)).toMatchObject({ length: 5, from: "2026-03-02", to: "2026-03-09" });
    expect(longestRun(daily, logs, YEAR, TODAY)).toMatchObject({ length: 2, from: "2026-03-02" });
    // Weekdays only: Friday to Monday is one step.
    const work: HabitRule = { ...daily, schedule: "weekdays", weekdays: 0b0011111 };
    expect(longestRun(work, new Map([["2026-03-06", 1], ["2026-03-09", 1]]), YEAR, TODAY)).toMatchObject({ length: 2 });
  });

  it("counts weeks for a habit done some times a week", () => {
    const twice: HabitRule = { ...daily, schedule: "weekly", perWeek: 2 };
    const logs = new Map([...row("2026-03-02", 2), ...row("2026-03-10", 3), ...row("2026-03-16", 1), ...row("2026-03-23", 2)]);
    const run = longestRun(twice, logs, YEAR, TODAY)!;
    expect(run).toEqual({ length: 2, unit: "week", from: "2026-03-02", to: "2026-03-15" });
    expect(runDays(run)).toBe(14);
    // A paused week adds to it only when the habit was kept up in full.
    const off = { pauses: [{ from: "2026-03-16", to: "2026-03-22" }] };
    expect(longestRun(twice, logs, YEAR, TODAY, off)).toMatchObject({ length: 3 });
    expect(longestRun(twice, new Map([...logs, ["2026-03-17", 1]]), YEAR, TODAY, off)).toMatchObject({ length: 4 });
  });

  it("has nothing to say without a tick, or for a habit to quit", () => {
    expect(longestRun(daily, new Map(), YEAR, TODAY)).toBeNull();
    expect(longestRun({ ...daily, type: "quit" }, new Map([["2026-03-02", 1]]), YEAR, TODAY)).toBeNull();
  });
});

describe("what stood out", () => {
  const month = (name: string, done: number, due: number) => ({ month: name, done, due, percent: due === 0 ? null : Math.round((done / due) * 100) });

  it("takes the month that kept most, and leaves out those with too little in them", () => {
    expect(bestMonth([month("2026-01", 3, 3), month("2026-02", 40, 60), month("2026-03", 50, 60), month("2026-04", 0, 0)])?.month).toBe("2026-03");
    expect(bestMonth([month("2026-02", 20, 40), month("2026-03", 30, 60)])?.month).toBe("2026-03");
  });

  it("doesn't call the only month the best one", () => {
    expect(bestMonth([month("2026-11", 4, 5), month("2026-12", 50, 60)])).toBeNull();
    expect(bestMonth([month("2026-11", 0, 50), month("2026-12", 0, 60)])).toBeNull();
  });

  it("only names a setup with enough trades that made something", () => {
    const trades = (setup: string | null, count: number, net: number): StatTrade[] => Array.from({ length: count }, () => ({ net, r: null, setup, entryAt: new Date("2026-05-05T14:00:00Z"), emotions: [], mood: null }));
    const setups = (...all: StatTrade[][]) => bestSetup(tradingStats(all.flat()).bySetup);
    expect(setups(trades("Lucky", MIN_GROUP - 1, 90_00), trades("Break", MIN_GROUP, 20_00), trades("Fade", MIN_GROUP + 5, 5_00), trades(null, 30, 50_00))?.label).toBe("Break");
    expect(setups(trades("Fade", MIN_GROUP, -5_00))).toBeNull();
    expect(setups(trades("Lucky", 2, 90_00))).toBeNull();
  });

  it("takes the lesson that held most often, else the latest", () => {
    expect(lessonThatHeld([{ id: 3, stillTrueCount: 0 }, { id: 2, stillTrueCount: 2 }, { id: 1, stillTrueCount: 2 }])).toMatchObject({ id: 2 });
    expect(lessonThatHeld([{ id: 3, stillTrueCount: 0 }, { id: 2, stillTrueCount: 0 }])).toMatchObject({ id: 3 });
    expect(lessonThatHeld([])).toBeNull();
  });
});

describe("the cards", () => {
  const filled = (...cards: WrappedCard[]) => Object.fromEntries(WRAPPED_CARDS.map((card) => [card, cards.includes(card)])) as Record<WrappedCard, boolean>;

  it("leaves out what has nothing on it", () => {
    expect(wrappedCards("2026", filled(...WRAPPED_CARDS))).toEqual(WRAPPED_CARDS);
    expect(wrappedCards("2026", filled("rings", "total"))).toEqual(["total", "rings"]);
    expect(wrappedCards("2026", filled())).toEqual([]);
  });

  it("keeps a month to four", () => {
    expect(wrappedCards("2026-12", filled(...WRAPPED_CARDS))).toEqual(["total", "streak", "media", "rings"]);
    expect(wrappedCards("2026-12", filled("total", "trading", "money", "rings"))).toEqual(["total", "trading", "rings"]);
  });

  it("counts a figure up without touching its signs", () => {
    expect(partOfFigure("€1,234.50", 0.5)).toBe("€617.25");
    expect(partOfFigure("5/8", 0)).toBe("0/8");
    expect(partOfFigure("−$2,400", 0.5)).toBe("−$1,200");
    expect(partOfFigure("84%", 1)).toBe("84%");
  });
});
