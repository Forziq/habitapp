import { describe, expect, it } from "vitest";
import { linkChoices, relinkToday, shareDays, streaks, todayCount, type HabitRule } from "@/lib/habits";

const DAILY: HabitRule = { type: "check", target: 1, schedule: "daily", weekdays: 127 };
const one = (logs: string[], over: { skipped?: string[]; pauses?: { from: string; to: string }[]; since?: string } = {}) => ({
  logs: new Map(logs.map((date) => [date, 1])),
  skipped: new Set(over.skipped ?? []),
  pauses: over.pauses ?? [],
  since: over.since ?? "2026-12-01",
});

describe("shareDays", () => {
  it("counts a day when any of them was done", () => {
    const { logs } = shareDays([one(["2026-12-10", "2026-12-12"]), one(["2026-12-11", "2026-12-12"])]);
    expect(streaks(DAILY, logs, "2026-12-13")).toEqual({ current: 3, best: 3 });
  });

  it("lets a day off only when every one that had begun is skipped or paused", () => {
    const paused = { pauses: [{ from: "2026-12-11", to: "2026-12-12" }] };
    const skipped = shareDays([one(["2026-12-10"], paused), one([], { skipped: ["2026-12-11"] })]);
    // The 11th is off for both. On the 12th the second one was still open.
    expect([...skipped.skipped]).toEqual(["2026-12-11"]);
    expect(skipped.pauses).toEqual([]);
    expect(streaks(DAILY, skipped.logs, "2026-12-13", skipped).current).toBe(0);

    const later = shareDays([one(["2026-12-10"], paused), one([], { since: "2026-12-13" })]);
    expect(later.pauses).toEqual([{ from: "2026-12-11", to: "2026-12-11" }, { from: "2026-12-12", to: "2026-12-12" }]);
    expect(streaks(DAILY, later.logs, "2026-12-13", later).current).toBe(1);
  });
});

const today = (id: number, over = {}) => ({ id, name: `Habit ${id}`, type: "check" as const, schedule: "daily" as const, archived: false, streakGroup: null as number | null, dueToday: true, doneToday: false, linkedDoneToday: false, skippedToday: false, pausedUntil: null, currentStreak: 4, ...over });

describe("today", () => {
  it("counts linked habits once, open or done", () => {
    const linked = { streakGroup: 1 };
    expect(todayCount([today(1, linked), today(2, linked), today(3)])).toEqual({ done: 0, due: 2 });
    expect(todayCount([today(1, { ...linked, doneToday: true }), today(2, { ...linked, dueToday: false }), today(3)])).toEqual({ done: 1, due: 2 });
    expect(todayCount([today(1, { ...linked, doneToday: true }), today(2, { ...linked, doneToday: true })])).toEqual({ done: 1, due: 1 });
  });

  it("passes a tick on to the others, and takes it back", () => {
    const ticked = today(1, { streakGroup: 1, doneToday: true, currentStreak: 5 });
    const after = relinkToday([ticked, today(2, { streakGroup: 1 }), today(3)], ticked);
    expect(after[0]).toMatchObject({ dueToday: true, linkedDoneToday: false, currentStreak: 5 });
    expect(after[1]).toMatchObject({ dueToday: false, linkedDoneToday: true, currentStreak: 5 });
    expect(after[2]).toMatchObject({ dueToday: true, linkedDoneToday: false, currentStreak: 4 });
    const undone = { ...ticked, doneToday: false, currentStreak: 4 };
    expect(relinkToday([undone, after[1]], undone)[1]).toMatchObject({ dueToday: true, linkedDoneToday: false, currentStreak: 4 });
  });
});

it("offers daily ticks that aren't archived, a group as one", () => {
  const habits = [today(1), today(2, { streakGroup: 1 }), today(3, { streakGroup: 1 }), today(4, { schedule: "weekly" }), today(5, { type: "count" }), today(6, { archived: true })];
  expect(linkChoices(habits)).toEqual([{ id: 1, label: "Habit 1" }, { id: 2, label: "Habit 2 and Habit 3" }]);
  expect(linkChoices(habits, 2)).toEqual([{ id: 1, label: "Habit 1" }, { id: 3, label: "Habit 3" }]);
});
