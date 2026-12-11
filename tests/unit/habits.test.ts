import { describe, expect, it } from "vitest";
import { historyGrid, isDone, isScheduled, streaks, type HabitRule } from "@/lib/habits";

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

describe("historyGrid", () => {
  const logs = new Map([["2026-12-09", 1]]);

  it("builds 12 weeks by default", () => {
    const grid = historyGrid(daily, logs, TODAY);
    expect(grid).toHaveLength(12);
    for (const row of grid) expect(row).toHaveLength(7);
    expect(grid[0][0].date).toBe("2026-09-21");
    const last = grid[11];
    expect(last[0].date).toBe("2026-12-07");
    expect(last[6].date).toBe("2026-12-13");
  });

  it("flags today, future, done and values", () => {
    const last = historyGrid(daily, logs, TODAY)[11];
    const byDate = Object.fromEntries(last.map((c) => [c.date, c]));
    expect(byDate["2026-12-11"].isToday).toBe(true);
    expect(byDate["2026-12-12"].isFuture).toBe(true);
    expect(byDate["2026-12-13"].isFuture).toBe(true);
    expect(byDate["2026-12-10"].isFuture).toBe(false);
    expect(byDate["2026-12-09"]).toMatchObject({ done: true, value: 1 });
    expect(byDate["2026-12-08"]).toMatchObject({ done: false, value: 0 });
  });

  it("supports a custom number of weeks", () => {
    const grid = historyGrid(daily, logs, TODAY, 4);
    expect(grid).toHaveLength(4);
    expect(grid[0][0].date).toBe("2026-11-16");
  });

  it("marks unscheduled days", () => {
    const mwf: HabitRule = { ...daily, schedule: "weekdays", weekdays: 0b0010101 };
    const grid = historyGrid(mwf, logs, TODAY);
    for (const row of grid) {
      expect(row[1].scheduled).toBe(false);
      expect(row[0].scheduled).toBe(true);
    }
  });

  it("puts a Monday today at the start of the last row", () => {
    const last = historyGrid(daily, logs, "2026-12-14")[11];
    expect(last[0]).toMatchObject({ date: "2026-12-14", isToday: true });
    for (const cell of last.slice(1)) expect(cell.isFuture).toBe(true);
  });
});
