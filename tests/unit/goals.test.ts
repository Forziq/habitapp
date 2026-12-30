import { describe, expect, it } from "vitest";
import { bodySummary, type BodyDay } from "@/lib/body";
import { addMonthsTo, monthsBetween } from "@/lib/day";
import { fitsIn, goalAmount, goalEstimate, goalFigure, goalProgress, goalShort, goalStanding, goalTime, isGoalPeriod, isPeriod, nextPeriod, periodKind, periodName, periodRange, weeksOf, type GoalSource, type GoalStep } from "@/lib/goals";

const HABITS: GoalSource = { type: "habits", habitIds: [1] };
const PNL: GoalSource = { type: "pnl", currency: "USD", kind: "live" };
const SAVED: GoalSource = { type: "saved", listId: 1, currency: "EUR" };
const step = (date: string, amount = 1): GoalStep => ({ date, amount, label: "x" });
const december = (today: string, steps: GoalStep[], target = 31, source: GoalSource = HABITS) => goalProgress({ source, period: "2026-12", target, steps, today });

describe("periods", () => {
  it("reads years and months", () => {
    expect(["2026", "2026-12", "2026-13", "26", "2026-1", "1999"].map(isPeriod)).toEqual([true, true, false, false, false, false]);
    expect(periodRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(periodRange("2026")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect([periodName("2026-12", "2026-12-23"), periodName("2027-01", "2026-12-23"), periodName("2026", "2026-12-23")]).toEqual(["December", "January 2027", "2026"]);
  });

  it("gives a week to the month most of its days are in", () => {
    // 1 December 2026 is a Tuesday, 31 December a Thursday.
    expect(weeksOf("2026-12", "monday")).toEqual(["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(weeksOf("2027-01", "monday")[0]).toBe("2027-01-04");
    const months = Array.from({ length: 12 }, (_, i) => weeksOf(`2026-${String(i + 1).padStart(2, "0")}`, "sunday"));
    expect(months.flat()).toEqual(weeksOf("2026", "sunday"));
  });
});

describe("progress", () => {
  it("is on pace while only today is missing", () => {
    expect(december("2026-12-11", Array.from({ length: 10 }, (_, i) => step(`2026-12-${String(i + 1).padStart(2, "0")}`)))).toMatchObject({ value: 10, behind: 0, state: "open", daysLeft: 21 });
    expect(december("2026-12-11", [step("2026-12-01")])).toMatchObject({ behind: 9 });
    expect(december("2026-12-01", [])).toMatchObject({ behind: 0, pace: 0, part: 0 });
  });

  it("starts the pace on the day the goal was added, with what it had by then", () => {
    const steps = [step("2026-12-03"), step("2026-12-09")];
    const added = (today: string) => goalProgress({ source: HABITS, period: "2026-12", target: 12, steps, today, added: "2026-12-12" });
    expect(added("2026-12-12")).toMatchObject({ behind: 0, pace: 2 / 12, start: { day: "2026-12-12", value: 2 } });
    // Half of the 20 days left are over, so half of the 10 that were left are due.
    expect(added("2026-12-22")).toMatchObject({ behind: 5, pace: 7 / 12 });
    // Added before it began: the period's first day counts.
    expect(goalProgress({ source: HABITS, period: "2026-12", target: 31, steps, today: "2026-12-11", added: "2026-11-02" }).behind).toBe(8);
  });

  it("counts being behind in whole units of money", () => {
    expect(december("2026-12-16", [step("2026-12-02", 100_00)], 310_00, SAVED).behind).toBe(50_00);
    expect(december("2026-12-16", [step("2026-12-02", 149_50)], 310_00, SAVED).behind).toBe(0);
  });

  it("never sets a pace for a trading result", () => {
    const progress = december("2026-12-20", [step("2026-12-02", -100_00)], 500_00, PNL);
    expect(progress).toMatchObject({ value: -100_00, part: 0, pace: null, behind: 0, state: "open" });
    expect(goalStanding(progress, PNL)).toBe("In progress");
  });

  it("ends done or short, and hasn't begun before its period", () => {
    const steps = [step("2026-12-03"), step("2026-12-09"), step("2026-12-19")];
    expect(december("2027-01-02", steps, 3)).toMatchObject({ state: "done", reachedOn: "2026-12-19", daysLeft: 0 });
    const missed = december("2027-01-02", steps, 4);
    expect(missed).toMatchObject({ state: "missed", behind: 0, pace: null });
    expect(goalStanding(missed, HABITS)).toBe("Ended at 3 of 4");
    expect(december("2026-11-30", [], 4)).toMatchObject({ state: "ahead", pace: null });
  });

  it("takes the day a total went over the target for good", () => {
    const steps = [step("2026-12-12", -60_00), step("2026-12-10", 120_00), step("2026-12-14", 50_00)];
    expect(december("2026-12-20", steps, 100_00, SAVED)).toMatchObject({ value: 110_00, state: "done", reachedOn: "2026-12-14" });
  });

  it("is never done without a target", () => {
    expect(december("2026-12-20", [], 0)).toMatchObject({ state: "open", part: 0 });
  });

  it("splits a year into months and a month into weeks, with every step in one of them", () => {
    const year = goalProgress({ source: HABITS, period: "2026", target: 12, steps: [step("2026-01-31"), step("2026-02-01"), step("2026-12-31")], today: "2026-12-23" });
    expect(year.bars.map((bar) => bar.value)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(year.bars.findIndex((bar) => bar.current)).toBe(11);
    const month = december("2026-12-23", [step("2026-12-01"), step("2026-12-06"), step("2026-12-07"), step("2026-12-31")]);
    expect(month.bars.map(({ from, to, value }) => [from.slice(8), to.slice(8), value])).toEqual([["01", "06", 2], ["07", "13", 1], ["14", "20", 0], ["21", "27", 0], ["28", "31", 1]]);
  });
});

describe("words", () => {
  it("says where a goal stands and how long is left", () => {
    const at = (today: string, steps: GoalStep[], target: number) => {
      const progress = december(today, steps, target);
      return [goalStanding(progress, HABITS), goalTime(progress, "2026-12", today)];
    };
    expect(at("2026-12-22", [step("2026-12-02")], 4)).toEqual(["1 behind", "10 days left"]);
    expect(at("2026-12-31", [step("2026-12-02")], 1)).toEqual(["Done", "Finished 29 days early"]);
    expect(at("2026-12-31", [], 1)).toEqual(["On pace", "Last day"]);
    expect(at("2026-11-30", [], 1)).toEqual(["Not started yet", "Starts in 1 day"]);
    expect(at("2027-01-05", [step("2026-12-31")], 1)).toEqual(["Done", "Finished on the last day"]);
  });

  it("writes amounts the way the goal counts", () => {
    expect(goalFigure(1200, HABITS)).toBe("1,200");
    expect([goalFigure(-40_00, SAVED), goalAmount(1000_00, SAVED)]).toEqual(["−€40", "€1,000"]);
    expect([goalFigure(120_50, PNL), goalAmount(500_00, PNL)]).toEqual(["+$120.50", "$500"]);
    const sol: GoalSource = { type: "pnl", currency: "SOL", kind: "live" };
    expect([goalFigure(1_500_000_000, sol), goalAmount(2_000_000_000, sol)]).toEqual(["+1.50 SOL", "2.00 SOL"]);
  });
});

describe("a week of Body", () => {
  const day = (date: string, more: Partial<BodyDay> = {}): BodyDay => ({ date, sleepMinutes: null, sleepEstimated: false, steps: null, workout: false, ...more });

  it("averages what there is and leaves today's steps out", () => {
    const days = [day("2026-12-21", { sleepMinutes: 420, steps: 8000, workout: true }), day("2026-12-22", { steps: 6001 }), day("2026-12-23", { sleepMinutes: 481, steps: 300, workout: true })];
    expect(bodySummary(days, "2026-12-23")).toEqual({ sleep: 451, estimated: 0, nights: 2, steps: 7001, workouts: 2 });
    expect(bodySummary([day("2026-12-21")], "2026-12-23")).toEqual({ sleep: null, estimated: 0, nights: 0, steps: null, workouts: 0 });
  });
});

describe("profit", () => {
  const PROFIT: GoalSource = { type: "profit", listId: null, currency: "EUR" };
  const at = (today: string, steps: GoalStep[], target = 30000) => {
    const progress = december(today, steps, target, PROFIT);
    return { progress, estimate: goalEstimate(progress, "2026-12", today) };
  };

  it("says when it gets there once there are seven days and a profit", () => {
    // €100 in ten days: €300 takes thirty.
    expect(at("2026-12-10", [step("2026-12-03", 10000)]).estimate).toEqual({ by: "2026-12-30" });
    // Half as fast goes past the month.
    expect(at("2026-12-10", [step("2026-12-03", 5000)]).estimate).toEqual({ by: "2027-01-29" });
  });
  it("says what a week would have to bring before that, or after a loss", () => {
    expect(at("2026-12-04", [step("2026-12-03", 10000)]).estimate).toEqual({ perWeek: 5000 });
    expect(at("2026-12-18", [step("2026-12-03", -5000)]).estimate).toEqual({ perWeek: 17500 });
  });
  it("leaves the week out in the last one, where it's all that is left", () => {
    expect(at("2026-12-25", [step("2026-12-03", -5000)]).estimate).toBeNull();
  });
  it("only says what a week has to bring for a year", () => {
    const year = (today: string) => goalEstimate(goalProgress({ source: PROFIT, period: "2026", target: 500000, steps: [step("2026-03-03", 60000)], today }), "2026", today);
    // 22 October to 31 December is ten weeks and a day.
    expect(year("2026-10-22")).toEqual({ perWeek: Math.ceil((440000 * 7) / 71) });
    expect(year("2026-12-27")).toBeNull();
  });
  it("says nothing more once it's reached or over", () => {
    expect(at("2026-12-10", [step("2026-12-03", 30000)]).estimate).toBeNull();
    expect(at("2027-01-02", []).estimate).toBeNull();
  });
  it("shows a loss with its sign", () => {
    expect(goalFigure(-1250, PROFIT)).toBe("−€12.50");
    expect(goalAmount(30000, PROFIT)).toBe("€300");
  });
  it("goes on to the next month or year", () => {
    expect(["2026-12", "2027-01", "2026"].map(nextPeriod)).toEqual(["2027-01", "2027-02", "2027"]);
  });
});

describe("long periods", () => {
  const LONG = "2026-12/2029-06";
  it("are told apart from months and years", () => {
    expect(["2026-12", "2026", LONG].map(periodKind)).toEqual(["month", "year", "long"]);
    expect([LONG, "2027-03/2028-02", "2026-12/2027-10", "2026-12/2036-11", "2026-12/2036-12", "2026-12/", "2026/2028", "2026-12/2027-12/2028-12"].map(isGoalPeriod)).toEqual([true, true, false, true, false, false, false, false]);
    // An address of a review or Wrapped takes no long one.
    expect(isPeriod(LONG)).toBe(false);
  });
  it("have a range and a name", () => {
    expect(periodRange(LONG)).toEqual({ from: "2026-12-01", to: "2029-06-30" });
    expect(periodName("2027-03/2028-02", "2027-05-01")).toBe("March 2027 to February 2028");
    expect(periodRange("2027-03/2028-02").to).toBe("2028-02-29");
  });
  it("hold shorter goals whose whole time is inside", () => {
    expect([fitsIn("2027-01", LONG), fitsIn("2027", LONG), fitsIn("2026", LONG), fitsIn("2029", LONG), fitsIn("2026-11", LONG), fitsIn("2027-01/2028-01", LONG), fitsIn("2026-12", "2026"), fitsIn("2027-01", "2026")]).toEqual([true, true, false, false, false, false, true, false]);
  });
  it("have a bar a month up to two years, and one a calendar year above that", () => {
    const bars = (period: string) => goalProgress({ source: SAVED, period, target: 100, steps: [step("2027-01-05", 40)], today: "2027-01-10" }).bars;
    expect(bars("2027-01/2028-12")).toHaveLength(24);
    expect(bars("2026-12/2028-12").map(({ from, to, value }) => [from, to, value])).toEqual([["2026-12-01", "2026-12-31", 0], ["2027-01-01", "2027-12-31", 40], ["2028-01-01", "2028-12-31", 0]]);
  });
  it("say how long is left in years, months or days", () => {
    const time = (today: string, period = LONG) => goalTime(goalProgress({ source: SAVED, period, target: 100, steps: [], today }), period, today);
    expect(time("2026-12-23")).toBe("2 years, 6 months left");
    expect(time("2027-07-01")).toBe("2 years left");
    expect(time("2029-01-15")).toBe("5 months left");
    expect(time("2029-06-01")).toBe("30 days left");
    expect(time("2029-06-30")).toBe("Last day");
    expect(time("2026-06-01")).toBe("Starts in 6 months");
    // Months' and years' goals read as before.
    expect(time("2026-12-23", "2026-12")).toBe("9 days left");
    expect(time("2026-01-01", "2026")).toBe("365 days left");
  });
  it("made of steps are only reached when he says so", () => {
    const of = (done: number, all: number, reached: string | null = null) => {
      const progress = goalProgress({ source: { type: "steps" }, period: LONG, target: all, steps: Array.from({ length: done }, () => step("2027-01-05")), today: "2027-02-01", reached });
      return [goalStanding(progress, { type: "steps" }), goalShort(progress, { type: "steps" }), progress.state, progress.pace];
    };
    expect(of(0, 0)).toEqual(["No steps yet", "–", "open", null]);
    expect(of(3, 7)).toEqual(["4 steps to go", "3/7", "open", null]);
    expect(of(2, 2)).toEqual(["All steps done", "2/2", "open", null]);
    expect(of(2, 2, "2027-01-20")).toEqual(["Reached", "2/2", "done", null]);
  });
});

describe("months between two days", () => {
  it("counts whole ones, and takes the last day of a shorter month", () => {
    expect(monthsBetween("2027-01-31", "2027-02-28")).toEqual({ months: 1, days: 0 });
    expect(monthsBetween("2027-01-15", "2027-03-14")).toEqual({ months: 1, days: 27 });
    expect(monthsBetween("2028-02-29", "2029-02-28")).toEqual({ months: 12, days: 0 });
    expect(monthsBetween("2027-05-05", "2027-05-05")).toEqual({ months: 0, days: 0 });
    expect(addMonthsTo("2026-12-31", 2)).toBe("2027-02-28");
  });
});
