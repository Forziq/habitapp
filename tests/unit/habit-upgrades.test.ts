import { describe, expect, it } from "vitest";
import {
  completion,
  habitDays,
  isDone,
  isScheduled,
  quitRuns,
  scheduleLabel,
  skipsInWeek,
  slipsPerWeek,
  streaks,
  weekProgress,
  weeklyCompletion,
  type HabitRule,
} from "@/lib/habits";

const daily: HabitRule = { type: "check", target: 1, schedule: "daily", weekdays: 0b1111111 };
const threeAWeek: HabitRule = { ...daily, schedule: "weekly", perWeek: 3 };
const logsOf = (dates: string[], value = 1) => new Map(dates.map((d) => [d, value]));
// Fri 11 Dec 2026; the week starts on Mon 7 Dec.
const TODAY = "2026-12-11";

describe("skipped days", () => {
  it("neither add to nor break a streak", () => {
    const logs = logsOf(["2026-12-07", "2026-12-08", "2026-12-10"]);
    expect(streaks(daily, logs, TODAY)).toEqual({ current: 1, best: 2 });
    expect(streaks(daily, logs, TODAY, { skipped: new Set(["2026-12-09"]) })).toEqual({ current: 3, best: 3 });
  });

  it("let a missed today carry the streak when today is skipped", () => {
    const logs = logsOf(["2026-12-09", "2026-12-10"]);
    expect(streaks(daily, logs, TODAY, { skipped: new Set([TODAY]) }).current).toBe(2);
  });

  it("show as skipped, are not due and don't count as missed", () => {
    const days = habitDays(daily, logsOf(["2026-12-07"]), "2026-12-07", TODAY, TODAY, "2026-01-01", { skipped: new Set(["2026-12-08"]) });
    expect(days.map((d) => d.state)).toEqual(["done", "skipped", "missed", "missed", "missed"]);
    expect(days[1].scheduled).toBe(false);
    expect(completion(days, TODAY)).toEqual({ done: 1, due: 3 });
  });

  it("are counted per week", () => {
    const skipped = new Set(["2026-12-06", "2026-12-08", "2026-12-14"]);
    expect(skipsInWeek(skipped, "2026-12-07")).toBe(1);
    expect(skipsInWeek(skipped, "2026-11-30")).toBe(1);
  });
});

describe("paused days", () => {
  const pauses = [{ from: "2026-12-08", to: "2026-12-10" }];

  it("protect the streak", () => {
    const logs = logsOf(["2026-12-06", "2026-12-07"]);
    expect(streaks(daily, logs, TODAY, { pauses })).toEqual({ current: 2, best: 2 });
    expect(streaks(daily, logsOf(["2026-12-06", "2026-12-07", TODAY]), TODAY, { pauses }).current).toBe(3);
  });

  it("show as paused, days to come included", () => {
    const days = habitDays(daily, new Map(), "2026-12-07", "2026-12-13", TODAY, "2026-01-01", { pauses: [{ from: TODAY, to: "2026-12-12" }] });
    expect(days.map((d) => d.state)).toEqual(["missed", "missed", "missed", "missed", "paused", "paused", "off"]);
  });

  it("still count a day that was done", () => {
    const days = habitDays(daily, logsOf(["2026-12-09"]), "2026-12-09", "2026-12-09", TODAY, "2026-01-01", { pauses });
    expect(days[0].state).toBe("done");
  });
});

describe("x times a week", () => {
  it("is never due on a given day", () => {
    expect(isScheduled(threeAWeek, TODAY)).toBe(false);
    const days = habitDays(threeAWeek, logsOf(["2026-12-07"]), "2026-12-07", TODAY, TODAY, "2026-01-01");
    expect(days.map((d) => d.state)).toEqual(["done", "off", "off", "off", "off"]);
  });

  it("counts weeks that hit the target, and an open week doesn't break it", () => {
    const logs = logsOf([
      "2026-11-23", "2026-11-25", "2026-11-27", // hit
      "2026-11-30", "2026-12-02", "2026-12-04", "2026-12-06", // hit
      "2026-12-08", // this week, still open
    ]);
    expect(streaks(threeAWeek, logs, TODAY)).toEqual({ current: 2, best: 2 });
    logs.set("2026-12-09", 1).set("2026-12-10", 1);
    expect(streaks(threeAWeek, logs, TODAY)).toEqual({ current: 3, best: 3 });
  });

  it("breaks on a week that fell short", () => {
    const logs = logsOf(["2026-11-23", "2026-11-25", "2026-11-27", "2026-11-30", "2026-12-02"]);
    expect(streaks(threeAWeek, logs, TODAY)).toEqual({ current: 0, best: 1 });
  });

  it("follows the week start", () => {
    // Sun 29 Nov to Sat 5 Dec holds 30 Nov, 2 and 4 Dec.
    const logs = logsOf(["2026-11-30", "2026-12-02", "2026-12-04"]);
    expect(streaks(threeAWeek, logs, TODAY, { weekStart: "sunday" }).current).toBe(1);
    expect(streaks(threeAWeek, logs, TODAY, { weekStart: "monday" }).current).toBe(1);
    logs.set("2026-12-06", 1);
    expect(streaks(threeAWeek, logs, TODAY, { weekStart: "sunday" }).best).toBe(1);
  });

  it("lowers the week's target by its skips and paused days", () => {
    expect(weekProgress(threeAWeek, logsOf(["2026-12-07"]), "2026-12-07", TODAY)).toEqual({ done: 1, target: 3 });
    expect(weekProgress(threeAWeek, logsOf(["2026-12-07"]), "2026-12-07", TODAY, { skipped: new Set(["2026-12-08"]) })).toEqual({ done: 1, target: 2 });
    const away = { pauses: [{ from: "2026-12-08", to: "2026-12-13" }] };
    expect(weekProgress(threeAWeek, logsOf(["2026-12-07"]), "2026-12-07", TODAY, away)).toEqual({ done: 1, target: 1 });
  });

  it("leaves a week out of the streak when it had no target left", () => {
    const logs = logsOf(["2026-11-23", "2026-11-25", "2026-11-27", "2026-12-07", "2026-12-08", "2026-12-09"]);
    const pauses = [{ from: "2026-11-30", to: "2026-12-06" }];
    expect(streaks(threeAWeek, logs, TODAY, { pauses })).toEqual({ current: 2, best: 2 });
  });

  it("works out completion by week, an open week counting once it's met", () => {
    const logs = logsOf(["2026-11-30", "2026-12-02", "2026-12-07"]);
    expect(weeklyCompletion(threeAWeek, logs, "2026-11-30", "2026-12-13", TODAY, "2026-01-01")).toEqual({ done: 2, due: 3 });
    logs.set("2026-12-08", 1).set("2026-12-09", 1).set("2026-12-10", 1);
    expect(weeklyCompletion(threeAWeek, logs, "2026-11-30", "2026-12-13", TODAY, "2026-01-01")).toEqual({ done: 5, due: 6 });
  });

  it("is labelled", () => {
    expect(scheduleLabel(threeAWeek)).toBe("3 times a week");
    expect(scheduleLabel({ ...threeAWeek, perWeek: 1 })).toBe("Once a week");
  });
});

describe("timed habits", () => {
  it("are done once the minutes reach the target", () => {
    const read: HabitRule = { ...daily, type: "duration", target: 30 };
    expect(isDone(read, 29)).toBe(false);
    expect(isDone(read, 30)).toBe(true);
  });
});

describe("quit habits", () => {
  const quit: HabitRule = { ...daily, type: "quit" };

  it("have no ticks and no streak of ticks", () => {
    expect(isDone(quit, 1)).toBe(false);
    expect(streaks(quit, logsOf(["2026-12-10"]), TODAY)).toEqual({ current: 0, best: 0 });
  });

  it("count days since the last slip, and the best run", () => {
    expect(quitRuns([], "2026-12-01", TODAY)).toEqual({ current: 10, best: 10 });
    expect(quitRuns(["2026-12-03", "2026-12-09"], "2026-11-21", TODAY)).toEqual({ current: 2, best: 12 });
    expect(quitRuns(["2026-12-09", "2026-12-03", TODAY], "2026-12-01", TODAY)).toEqual({ current: 0, best: 6 });
    expect(quitRuns(["2026-12-12"], "2026-12-01", TODAY)).toEqual({ current: 10, best: 10 });
  });

  it("show slips by week, the week of today last", () => {
    const weeks = slipsPerWeek(["2026-12-08", "2026-12-08", "2026-12-01", "2026-11-01"], TODAY, "monday", 3);
    expect(weeks).toEqual([
      { from: "2026-11-23", slips: 0 },
      { from: "2026-11-30", slips: 1 },
      { from: "2026-12-07", slips: 2 },
    ]);
  });
});
