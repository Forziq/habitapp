import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habits as habitsTable, settings, users } from "@/db/schema";
import { createGoal, listGoals } from "@/server/services/goals";
import { habitHistory, habitOverview } from "@/server/services/habit-stats";
import * as habits from "@/server/services/habits";
import { listReminders } from "@/server/services/reminders";
import { monthReview, weekReview } from "@/server/services/reviews";
import { logHabitByName, whatsLeft } from "@/server/services/shortcuts";
import { getToday } from "@/server/services/today";
import { getWrapped } from "@/server/services/wrapped";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Wed 16 Dec 2026, noon. The week runs Mon 14 to Sun 20.
const TODAY = "2026-12-16";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});
afterEach(() => vi.useRealTimers());

const startedOn = (habitId: number, date: string) => getDb().update(habitsTable).set({ createdAt: new Date(`${date}T12:00:00Z`) }).where(eq(habitsTable.id, habitId)).run();

/** Trading since the 10th with every day up to the 14th done, QuotePaid since the 14th with the 15th done. */
function pair() {
  const trading = habits.createHabit({ name: "Work on trading" });
  startedOn(trading.id, "2026-12-10");
  for (const day of [10, 11, 12, 13, 14]) habits.setHabitLog(trading.id, `2026-12-${day}`, 1);
  const quotePaid = habits.createHabit({ name: "Work on QuotePaid", sharesStreakWith: trading.id });
  startedOn(quotePaid.id, "2026-12-14");
  habits.setHabitLog(quotePaid.id, "2026-12-15", 1);
  return { trading: trading.id, quotePaid: quotePaid.id };
}

describe("linked habits", () => {
  it("share a streak that either tick keeps, from the first day of the oldest", () => {
    const { trading, quotePaid } = pair();
    expect(habits.getHabit(trading)).toMatchObject({ currentStreak: 6, bestStreak: 6, dueToday: true, sharesStreakWith: [{ id: quotePaid, name: "Work on QuotePaid" }] });
    expect(habits.getHabit(quotePaid)).toMatchObject({ currentStreak: 6, bestStreak: 6, dueToday: true, sharesStreakWith: [{ id: trading, name: "Work on trading" }] });
    habits.setHabitLog(quotePaid, TODAY, 1);
    expect(habits.getHabit(trading)).toMatchObject({ currentStreak: 7, doneToday: false, dueToday: false, onToday: true, linkedDoneToday: true });
    habits.setHabitLog(trading, TODAY, 1);
    expect(habits.getHabit(trading)).toMatchObject({ currentStreak: 7, doneToday: true, onToday: true });
  });

  it("are only let off together", () => {
    const { trading, quotePaid } = pair();
    habits.skipDay(trading, TODAY);
    expect(habits.getHabit(quotePaid)).toMatchObject({ dueToday: true, currentStreak: 6 });
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    expect(habits.getHabit(quotePaid).currentStreak).toBe(0);
    habits.skipDay(quotePaid, TODAY);
    expect(habits.getHabit(quotePaid).currentStreak).toBe(6);
  });

  it("count once in the totals and keep their own days", () => {
    const { trading, quotePaid } = pair();
    const overview = habitOverview(TODAY, "monday");
    expect(overview.last30).toEqual({ done: 6, due: 6, percent: 100 });
    expect(overview.thisWeek).toMatchObject({ done: 2, due: 2, percent: 100 });
    expect(overview.thisWeek.days.slice(0, 3).map(({ done, due }) => [done, due])).toEqual([[1, 1], [1, 1], [0, 1]]);
    expect(overview.habits.map((habit) => habit.last30)).toEqual([{ done: 5, due: 6, percent: 83 }, { done: 1, due: 2, percent: 50 }]);
    const { timesDone, days } = habitHistory(trading, TODAY, "monday");
    expect(timesDone).toBe(5);
    expect(days.slice(-3).map((day) => day.state)).toEqual(["done", "covered", "missed"]);
    expect(habitHistory(quotePaid, TODAY, "monday").days.at(-3)!.state).toBe("covered");
  });

  it("are one thing left, by name, in Reminders and on Today", () => {
    const { trading, quotePaid } = pair();
    getDb().insert(users).values({ id: 1, username: "owner", passwordHash: "x" }).run();
    getDb().insert(settings).values({ userId: 1, habitsInReminders: true }).run();
    expect(whatsLeft()).toMatchObject({ habits: ["Work on trading or Work on QuotePaid"], text: expect.stringContaining("1 habit left: Work on trading or Work on QuotePaid.") });
    expect(logHabitByName("quotepaid", undefined, TODAY, TODAY).text).toBe("Work on QuotePaid done. 7 days in a row.");
    expect(whatsLeft()).toMatchObject({ habits: [], text: expect.stringContaining("All habits done.") });
    expect(getToday(TODAY).habits.map((habit) => habit.id)).toEqual([trading, quotePaid]);
    expect(listReminders("habits").map((one) => /SUMMARY:(.*)/.exec(one.document)?.[1].trim())).toEqual(["Work on QuotePaid"]);
  });

  it("count once in reviews and Wrapped, with the streak named as shared", () => {
    pair();
    const week = weekReview("2026-12-14").habits!;
    expect(week).toMatchObject({ done: 2, due: 2, percent: 100 });
    expect(week.habits.map(({ name, done, streak, streakSharedWith }) => ({ name, done, streak, streakSharedWith }))).toEqual([
      { name: "Work on trading", done: 1, streak: 6, streakSharedWith: ["Work on QuotePaid"] },
      { name: "Work on QuotePaid", done: 1, streak: 6, streakSharedWith: ["Work on trading"] },
    ]);
    expect(monthReview("2026-12").highlights.streak).toMatchObject({ name: "Work on trading or Work on QuotePaid", length: 6 });
    expect(getWrapped("2026-12")).toMatchObject({ habits: { ticks: 6, done: 6, due: 6 }, streak: { name: "Work on trading or Work on QuotePaid", length: 6 } });
  });

  it("fill a goal with the named habit's own days only", () => {
    const { trading, quotePaid } = pair();
    createGoal({ name: "Work on trading every day", period: "2026-12", source: { type: "habits", habitIds: [trading] }, target: 20 });
    const value = () => listGoals("2026-12")[0].progress.value;
    expect(value()).toBe(5);
    habits.setHabitLog(quotePaid, TODAY, 1);
    expect(value()).toBe(5);
    habits.setHabitLog(trading, TODAY, 1);
    expect(value()).toBe(6);
  });
});

describe("linking and unlinking", () => {
  const group = (habitId: number) => getDb().select().from(habitsTable).where(eq(habitsTable.id, habitId)).get()!.streakGroup;

  it("joins the other habit's group and clears a group with one left", () => {
    const { trading, quotePaid } = pair();
    const reading = habits.createHabit({ name: "Read" });
    expect(habits.updateHabit(reading.id, { sharesStreakWith: quotePaid }).sharesStreakWith.map((one) => one.id)).toEqual([trading, quotePaid]);
    habits.updateHabit(reading.id, { sharesStreakWith: null });
    expect(habits.getHabit(trading).sharesStreakWith).toHaveLength(1);
    // A change of something else leaves the link, and another schedule ends it.
    expect(habits.updateHabit(trading, { name: "Trading" }).sharesStreakWith).toHaveLength(1);
    expect(habits.updateHabit(trading, { schedule: "weekly" })).toMatchObject({ sharesStreakWith: [], streakGroup: null });
    expect([group(trading), group(quotePaid)]).toEqual([null, null]);
  });

  it("ends while a habit is archived, and comes back with it", () => {
    const { trading, quotePaid } = pair();
    habits.setHabitArchived(quotePaid, true);
    expect(habits.getHabit(trading)).toMatchObject({ sharesStreakWith: [], streakGroup: null, currentStreak: 0 });
    habits.setHabitArchived(quotePaid, false);
    expect(habits.getHabit(trading)).toMatchObject({ currentStreak: 6, sharesStreakWith: [{ id: quotePaid }] });
    habits.deleteHabit(quotePaid);
    expect(group(trading)).toBeNull();
  });

  it("refuses what can't share a streak", () => {
    const read = habits.createHabit({ name: "Read" });
    const run = habits.createHabit({ name: "Run", schedule: "weekly" });
    const old = habits.createHabit({ name: "Old" });
    habits.setHabitArchived(old.id, true);
    expect(() => habits.updateHabit(read.id, { sharesStreakWith: read.id })).toThrow("can't share a streak with itself");
    expect(() => habits.updateHabit(read.id, { sharesStreakWith: run.id })).toThrow("Only daily habits");
    expect(() => habits.updateHabit(run.id, { sharesStreakWith: read.id })).toThrow("Only daily habits");
    expect(() => habits.updateHabit(read.id, { sharesStreakWith: old.id })).toThrow("is archived");
    expect(() => habits.updateHabit(read.id, { sharesStreakWith: 99 })).toThrow("Unknown habit");
    expect([group(read.id), group(run.id)]).toEqual([null, null]);
  });

  it("works over REST and MCP", async () => {
    const token = newToken("write");
    const { trading, quotePaid } = pair();
    const cut = await rest("PATCH", `/habits/${quotePaid}`, { token, body: { sharesStreakWith: null } });
    expect(cut.body.habit).toMatchObject({ sharesStreakWith: [], currentStreak: 1 });
    const client = await mcpClient(token);
    const linked = await client.callTool({ name: "update_habit", arguments: { id: quotePaid, sharesStreakWith: trading } });
    expect(linked.isError).toBeFalsy();
    expect(habits.getHabit(quotePaid)).toMatchObject({ sharesStreakWith: [{ id: trading, name: "Work on trading" }], currentStreak: 6 });
  });
});
