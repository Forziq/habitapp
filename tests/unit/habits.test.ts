import { describe, expect, it } from "vitest";
import {
  completion,
  countStep,
  dailyAverage,
  dayState,
  firstDay,
  habitDays,
  historyWeeks,
  isDone,
  isScheduled,
  percent,
  scheduleLabel,
  singular,
  streaks,
  sumCompletion,
  type HabitRule,
} from "@/lib/habits";

const daily: HabitRule = { type: "check", target: 1, schedule: "daily", weekdays: 0b1111111 };
const monToFri: HabitRule = { type: "check", target: 1, schedule: "weekdays", weekdays: 0b0011111 };
const logsOf = (dates: string[], value = 1) => new Map(dates.map((d) => [d, value]));
const TODAY = "2026-12-11";

describe("isScheduled", () => {
  it("is always true for daily", () => {
    expect(isScheduled(daily, "2026-12-08")).toBe(true);
    expect(isScheduled(daily, "2026-12-13")).toBe(true);
  });

  it("follows the weekday mask", () => {
    const mwf: HabitRule = { ...daily, schedule: "weekdays", weekdays: 0b0010101 };
    expect(isScheduled(mwf, "2026-12-07")).toBe(true);
    expect(isScheduled(mwf, "2026-12-08")).toBe(false);
    expect(isScheduled(mwf, "2026-12-11")).toBe(true);
    expect(isScheduled(mwf, "2026-12-13")).toBe(false);
    const sunday: HabitRule = { ...mwf, weekdays: 1 << 6 };
    expect(isScheduled(sunday, "2026-12-13")).toBe(true);
  });
});

describe("isDone", () => {
  it("handles check habits", () => {
    expect(isDone(daily, undefined)).toBe(false);
    expect(isDone(daily, 0)).toBe(false);
    expect(isDone(daily, 1)).toBe(true);
  });

  it("handles count habits", () => {
    const count: HabitRule = { ...daily, type: "count", target: 8 };
    expect(isDone(count, 7)).toBe(false);
    expect(isDone(count, 8)).toBe(true);
    expect(isDone(count, 9)).toBe(true);
    const zero: HabitRule = { ...count, target: 0 };
    expect(isDone(zero, 0)).toBe(false);
    expect(isDone(zero, 1)).toBe(true);
  });
});

describe("streaks", () => {
  it("is zero with no logs", () => {
    expect(streaks(daily, new Map(), TODAY)).toEqual({ current: 0, best: 0 });
  });

  it("does not break on a pending today", () => {
    const logs = logsOf(["2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(streaks(daily, logs, TODAY)).toEqual({ current: 3, best: 3 });
  });

  it("includes today when done", () => {
    const logs = logsOf(["2026-12-08", "2026-12-09", "2026-12-10", TODAY]);
    expect(streaks(daily, logs, TODAY)).toEqual({ current: 4, best: 4 });
  });

  it("breaks on a missed day", () => {
    const logs = logsOf(["2026-12-08", "2026-12-10"]);
    expect(streaks(daily, logs, TODAY)).toEqual({ current: 1, best: 1 });
  });

  it("tracks best separately from current", () => {
    const logs = logsOf([
      "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05",
      "2026-12-09", "2026-12-10",
    ]);
    expect(streaks(daily, logs, TODAY)).toEqual({ current: 2, best: 5 });
  });

  it("is zero when yesterday was missed", () => {
    expect(streaks(daily, logsOf(["2026-12-09"]), TODAY).current).toBe(0);
  });

  it("ignores future logs", () => {
    expect(streaks(daily, logsOf(["2026-12-12"]), TODAY)).toEqual({ current: 0, best: 0 });
  });

  it("ignores zero-value logs", () => {
    expect(streaks(daily, logsOf(["2026-12-10"], 0), TODAY)).toEqual({ current: 0, best: 0 });
  });

  it("skips unscheduled days for weekday habits", () => {
    const dates = [
      "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08",
      "2026-12-09", "2026-12-10", "2026-12-11",
    ];
    expect(streaks(monToFri, logsOf(dates), "2026-12-14")).toEqual({ current: 7, best: 7 });
    const missing = dates.filter((d) => d !== "2026-12-11");
    expect(streaks(monToFri, logsOf(missing), "2026-12-14")).toEqual({ current: 0, best: 6 });
  });

  it("ignores logs on unscheduled days", () => {
    const dates = [
      "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08",
      "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12",
    ];
    expect(streaks(monToFri, logsOf(dates), "2026-12-14")).toEqual({ current: 7, best: 7 });
    const withoutFri = dates.filter((d) => d !== "2026-12-11");
    expect(streaks(monToFri, logsOf(withoutFri), "2026-12-14").current).toBe(0);
  });

  it("uses the count target", () => {
    const count: HabitRule = { ...daily, type: "count", target: 3 };
    const logs = new Map([
      ["2026-12-08", 3],
      ["2026-12-09", 2],
      ["2026-12-10", 3],
    ]);
    expect(streaks(count, logs, TODAY)).toEqual({ current: 1, best: 1 });
  });

  it("is zero for an empty weekday mask", () => {
    const none: HabitRule = { ...daily, schedule: "weekdays", weekdays: 0 };
    expect(streaks(none, logsOf(["2026-12-09", "2026-12-10"]), TODAY)).toEqual({
      current: 0,
      best: 0,
    });
  });
});

describe("historyWeeks", () => {
  const logs = new Map([["2026-12-09", 1]]);
  const SINCE = "2026-01-01";

  it("builds 12 weeks by default, ending with the week of today", () => {
    const weeks = historyWeeks(daily, logs, TODAY, SINCE, "monday");
    expect(weeks).toHaveLength(12);
    for (const week of weeks) expect(week).toHaveLength(7);
    expect(weeks[0][0].date).toBe("2026-09-21");
    expect(weeks[11][0].date).toBe("2026-12-07");
    expect(weeks[11][6].date).toBe("2026-12-13");
  });

  it("starts weeks on Sunday when asked", () => {
    const weeks = historyWeeks(daily, logs, TODAY, SINCE, "sunday", 2);
    expect(weeks.map((week) => week[0].date)).toEqual(["2026-11-29", "2026-12-06"]);
  });

  it("gives every day a state", () => {
    const last = historyWeeks(daily, logs, TODAY, SINCE, "monday")[11];
    expect(last.map((d) => d.state)).toEqual(["missed", "missed", "done", "missed", "missed", "off", "off"]);
  });

  it("turns days before the habit existed and unscheduled days off", () => {
    expect(historyWeeks(daily, logs, TODAY, "2026-12-09", "monday", 1)[0].map((d) => d.state)).toEqual([
      "off", "off", "done", "missed", "missed", "off", "off",
    ]);
    const mwf: HabitRule = { ...daily, schedule: "weekdays", weekdays: 0b0010101 };
    for (const week of historyWeeks(mwf, logs, TODAY, SINCE, "monday")) {
      expect(week[0].scheduled).toBe(true);
      expect(week[1].scheduled).toBe(false);
    }
  });
});

describe("dayState", () => {
  const water: HabitRule = { ...daily, type: "count", target: 8 };
  it.each([
    [0, true, "missed"],
    [0, false, "off"],
    [5, true, "part"],
    [8, true, "done"],
    [8, false, "done"],
  ] as const)("value %i, scheduled %s is %s", (value, scheduled, expected) => {
    expect(dayState(water, value, scheduled)).toBe(expected);
  });
});

describe("completion", () => {
  const week = (logs: Map<string, number>, since = "2026-01-01") => habitDays(daily, logs, "2026-12-07", TODAY, TODAY, since);

  it("leaves today out until it's done", () => {
    expect(completion(week(logsOf(["2026-12-07", "2026-12-08"])), TODAY)).toEqual({ done: 2, due: 4 });
    expect(completion(week(logsOf(["2026-12-07", TODAY])), TODAY)).toEqual({ done: 2, due: 5 });
  });

  it("only counts days since the habit existed", () => {
    expect(completion(week(logsOf(["2026-12-10"]), "2026-12-10"), TODAY)).toEqual({ done: 1, due: 1 });
  });

  it("gives no percentage when nothing was due", () => {
    expect(percent({ done: 0, due: 0 })).toBeNull();
    expect(percent(sumCompletion([{ done: 2, due: 4 }, { done: 3, due: 4 }]))).toBe(63);
  });
});

describe("firstDay", () => {
  it("is the day it was added, or the first log if that's earlier", () => {
    expect(firstDay("2026-12-05", logsOf(["2026-12-09"]))).toBe("2026-12-05");
    expect(firstDay("2026-12-05", logsOf(["2026-12-01", "2026-12-09"]))).toBe("2026-12-01");
  });
});

describe("dailyAverage", () => {
  const water: HabitRule = { ...daily, type: "count", target: 8 };
  it("averages the days that were due and skips today while it's open", () => {
    const logs = new Map([["2026-12-09", 8], ["2026-12-10", 4], [TODAY, 2]]);
    expect(dailyAverage(habitDays(water, logs, "2026-12-08", TODAY, TODAY, "2026-12-08"), TODAY)).toBe(4);
    expect(dailyAverage([], TODAY)).toBeNull();
  });
});

describe("labels and steps", () => {
  it.each([[1, 1], [8, 1], [20, 1], [100, 5], [2000, 100], [8000, 500], [10_000, 500]])("target %i steps by %i", (target, step) => {
    expect(countStep(target)).toBe(step);
  });

  it.each([
    [0b1111111, "Every day"],
    [0b0111111, "Mon to Sat"],
    [0b0010101, "Mon, Wed, Fri"],
    [0b1100000, "Sat, Sun"],
    [0b0000001, "Mon"],
  ])("schedule %i is %s", (weekdays, label) => {
    expect(scheduleLabel({ schedule: "weekdays", weekdays })).toBe(label);
  });

  it.each([["glasses", "glass"], ["pages", "page"], ["minutes", "minute"], ["boxes", "box"], ["km", "km"], ["press", "press"]])(
    "one of %s is %s",
    (unit, one) => {
      expect(singular(unit)).toBe(one);
    },
  );
});
