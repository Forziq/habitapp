import { describe, expect, it } from "vitest";
import {
  changedDigits,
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
  tickAdds,
  weekProgress,
  weeklyCompletion,
  type DaysOff,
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

describe("tickAdds", () => {
  // What is shown at once has to be what the server works out a moment later, or the figure would jump back.
  const SINCE = "2026-12-01";
  const threeAWeek: HabitRule = { type: "check", target: 1, schedule: "weekly", weekdays: 0b1111111, perWeek: 3 };
  const paused = (from: string, to: string): DaysOff => ({ pauses: [{ from, to }] });
  const cases: [string, HabitRule, string, string[], DaysOff?][] = [
    ["a daily habit", daily, "2026-12-11", ["2026-12-09", "2026-12-10"]],
    ["the first tick ever", daily, "2026-12-11", []],
    ["a day it's due", monToFri, "2026-12-11", ["2026-12-10"]],
    ["a day it isn't due", monToFri, "2026-12-12", ["2026-12-10", "2026-12-11"]],
    ["a week not met yet", threeAWeek, "2026-12-11", ["2026-12-08"]],
    ["the tick that meets the week", threeAWeek, "2026-12-11", ["2026-12-08", "2026-12-09"]],
    ["a bonus tick", threeAWeek, "2026-12-11", ["2026-12-07", "2026-12-08", "2026-12-09"]],
    ["a paused day", daily, "2026-12-11", ["2026-12-08", "2026-12-09"], paused("2026-12-10", "2026-12-14")],
    ["a paused day it isn't due", monToFri, "2026-12-12", ["2026-12-10"], paused("2026-12-11", "2026-12-14")],
    ["the tick that meets a week paused halfway", threeAWeek, "2026-12-11", ["2026-12-07"], paused("2026-12-09", "2026-12-20")],
    ["a paused week not kept up in full", threeAWeek, "2026-12-11", ["2026-12-08"], paused("2026-12-07", "2026-12-20")],
    ["a paused week kept up in full", threeAWeek, "2026-12-11", ["2026-12-08", "2026-12-09"], paused("2026-12-07", "2026-12-20")],
  ];

  it.each(cases)("matches the full sums: %s", (_, habit, today, dates, off = {}) => {
    const weekly = habit.schedule === "weekly";
    const figures = (logs: Map<string, number>) => ({
      scheduledToday: isScheduled(habit, today),
      weekProgress: weekly ? weekProgress(habit, logs, "2026-12-07", today, off, SINCE) : null,
      perWeek: habit.perWeek,
      pausedUntil: off.pauses?.[0].to,
      streak: streaks(habit, logs, today, off, SINCE).current,
      month: weekly ? weeklyCompletion(habit, logs, SINCE, today, today, SINCE, off) : completion(habitDays(habit, logs, SINCE, today, today, SINCE, off), today),
    });
    const open = figures(logsOf(dates));
    const ticked = figures(logsOf([...dates, today]));
    const adds = tickAdds(open, 1);
    expect(ticked.streak - open.streak).toBe(adds.streak);
    expect(ticked.month).toEqual({ done: open.month.done + adds.ticks, due: open.month.due + adds.ticks });
    expect(tickAdds(ticked, -1)).toEqual({ streak: 0 - adds.streak, ticks: 0 - adds.ticks });
  });
});

describe("changedDigits", () => {
  const changes = (from: number, to: number) => changedDigits(from, to).map(({ digit, before }) => (before === null ? digit : `${before}>${digit}`));

  it("leaves digits that stay the same alone", () => {
    expect(changes(12, 13)).toEqual(["1", "2>3"]);
    expect(changes(112, 113)).toEqual(["1", "1", "2>3"]);
  });

  it("gives every digit that carries over", () => {
    expect(changes(19, 20)).toEqual(["1>2", "9>0"]);
    expect(changes(109, 110)).toEqual(["1", "0>1", "9>0"]);
  });

  it("has nothing before a new place", () => {
    expect(changes(9, 10)).toEqual([">1", "9>0"]);
    expect(changes(99, 100)).toEqual([">1", "9>0", "9>0"]);
  });
});
