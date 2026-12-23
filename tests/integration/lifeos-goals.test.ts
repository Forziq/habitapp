import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, goals as goalTable, healthDays, settings, users } from "@/db/schema";
import * as body from "@/server/services/body";
import * as goals from "@/server/services/goals";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import { createList, deleteList, inboxId } from "@/server/services/lists";
import * as money from "@/server/services/money";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

/** A Wednesday afternoon. */
const NOW = new Date("2026-12-23T15:00:00Z");
let userId: number;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId }).run();
  return () => void vi.useRealTimers();
});

const habit = (name = "Read", more: Partial<habits.HabitInput> = {}) => habits.createHabit({ name, ...more }).id;
const monthly = (source: goals.GoalSourceInput, target?: string | number, more: Partial<goals.GoalInput> = {}) => goals.createGoal({ name: "A goal", period: "2026-12", source, target, ...more });
/** As if every goal had been there from the start. */
const addedLongAgo = () => getDb().update(goalTable).set({ createdAt: new Date("2025-12-01T12:00:00Z") }).run();
const progress = (id: number) => goals.getGoal(id).progress;
const trade = (day: string, pnl: string | null, more: Partial<trading.TradeInput> = {}) =>
  trading.createTrade({ instrument: "MES", direction: "long", entryAt: `${day} 15:00`, exitAt: pnl === null ? null : `${day} 15:30`, entryPrice: "6000", size: 1, pnl, fees: "0", kind: "live", ...more });

describe("what fills a goal", () => {
  it("counts the days habits were done, in the period only, without skips and part-done days", () => {
    const read = habit();
    const water = habit("Water", { type: "count", target: 8 });
    for (const date of ["2026-11-30", "2026-12-01", "2026-12-22"]) habits.setHabitLog(read, date, 1);
    habits.setHabitLog(water, "2026-12-22", 8);
    habits.setHabitLog(water, "2026-12-21", 3);
    const { id } = monthly({ type: "habits", habitIds: [read, water, read] }, 20);
    expect(progress(id).behind).toBe(0);
    addedLongAgo();
    const goal = goals.getGoal(id);
    expect(goal).toMatchObject({ filledBy: "Read and Water", progress: { value: 3, target: 20, behind: 11, daysLeft: 9, state: "open" } });
    expect(goal.feeds).toEqual([{ label: "Read", href: `/habits/${read}`, figure: "2 days" }, { label: "Water", href: `/habits/${water}`, figure: "1 day" }]);
    expect(goal.steps.map((step) => step.date)).toEqual(["2026-12-22", "2026-12-22", "2026-12-01"]);
  });

  it("is done when all its tasks are, whenever that was", () => {
    const [one, two] = tasks.createTasks([{ title: "Book the test" }, { title: "Pass it" }]);
    vi.setSystemTime(new Date("2026-11-20T12:00:00Z"));
    tasks.completeTask(one.id);
    vi.setSystemTime(NOW);
    const { id } = monthly({ type: "tasks", taskIds: [one.id, two.id] });
    expect(goals.getGoal(id)).toMatchObject({ nextTask: { title: "Pass it" }, progress: { value: 1, target: 2 } });
    tasks.completeTask(two.id);
    expect(goals.getGoal(id)).toMatchObject({ nextTask: null, progress: { state: "done", reachedOn: "2026-12-23" } });
    tasks.deleteTask(one.id);
    expect(progress(id)).toMatchObject({ value: 1, target: 1 });
    tasks.deleteTask(two.id);
    expect(goals.getGoal(id)).toMatchObject({ filledBy: null, progress: { state: "open", part: 0 } });
  });

  it("counts a list's tasks by the app's day they were ticked off on", () => {
    const { id: listId } = createList("College");
    const [old, late, next] = tasks.createTasks(["Old", "Late", "Next"].map((title) => ({ title, listId })));
    vi.setSystemTime(new Date("2026-12-01T03:30:00Z"));
    tasks.completeTask(old.id);
    vi.setSystemTime(NOW);
    tasks.completeTask(late.id);
    const { id } = monthly({ type: "list", listId }, 5);
    expect(goals.getGoal(id)).toMatchObject({ filledBy: "the College list", nextTask: { id: next.id }, progress: { value: 1 } });
    deleteList(listId);
    expect(goals.getGoal(id)).toMatchObject({ filledBy: null, feeds: [], progress: { value: 0 } });
  });

  it("counts closed trades of one kind, and adds their result up after fees in one currency", () => {
    trade("2026-12-02", "120", { fees: "20" });
    trade("2026-12-03", "-40");
    trade("2026-12-04", "500", { kind: "paper" });
    trade("2026-12-04", "500", { kind: "backtest" });
    trade("2026-12-04", null);
    trade("2026-12-04", "10", { instrument: "EURUSD", source: "forex", currency: "EUR" });
    trade("2026-11-30", "999");
    trading.deleteTrade(trade("2026-12-05", "77").id);
    expect(progress(monthly({ type: "trades", kind: "live" }, 10).id).value).toBe(3);
    // The Trading tab shows paper trades, so that's what a goal counts unless it says otherwise.
    expect(progress(monthly({ type: "trades" }, 10).id).value).toBe(1);
    expect(progress(monthly({ type: "trades", side: "solana" }, 10).id).value).toBe(0);
    expect(progress(monthly({ type: "pnl", currency: "usd", kind: "live" }, "500").id)).toMatchObject({ value: 60_00, target: 500_00, behind: 0, pace: null });
    expect(goals.createGoal({ name: "SOL", period: "2026", source: { type: "pnl", currency: "SOL" }, target: "1.5" })).toMatchObject({ source: { kind: "live" }, progress: { target: 1_500_000_000 } });
  });

  it("takes what was spent from a money list off what came in", () => {
    const listId = money.createMoneyList({ name: "Holiday", colour: "cobalt" }).id;
    const add = (kind: "income" | "expense", amount: string, date: string, currency: "EUR" | "USD" = "EUR") => money.createEntry({ kind, amount, currency, listId, date, note: "" });
    add("income", "300", "2026-12-01");
    add("expense", "45.50", "2026-12-10");
    add("income", "100", "2026-12-10", "USD");
    add("income", "100", "2026-11-10");
    const { id, source } = monthly({ type: "saved", list: "holiday" }, "1000");
    addedLongAgo();
    expect(source).toEqual({ type: "saved", listId, currency: "EUR" });
    expect(goals.getGoal(id)).toMatchObject({ progress: { value: 254_50, target: 1000_00, behind: 455_00 }, feeds: [{ label: "Holiday", figure: "€254.50" }] });
  });

  it("counts weeks with enough workouts, from Health and the linked habit, each day once", () => {
    const gym = habit("Gym", { healthMetric: "workouts", healthThreshold: 1 });
    const health = (date: string, workouts: number) => getDb().insert(healthDays).values({ date, workouts, updatedAt: NOW }).run();
    // The week of 30 November is December's: most of its days are.
    health("2026-11-30", 2);
    health("2026-12-05", 1);
    habits.setHabitLog(gym, "2026-12-05", 1);
    health("2026-12-08", 0);
    habits.setHabitLog(gym, "2026-12-09", 1);
    health("2026-12-22", 1);
    const { id } = monthly({ type: "workout_weeks", perWeek: 2 }, 4);
    expect(goals.getGoal(id)).toMatchObject({ progress: { value: 1 }, steps: [{ date: "2026-12-05", label: "Week of 30 Nov, 2 workouts" }], feeds: [{ figure: "1 of 2 this week" }] });
    habits.setHabitLog(gym, "2026-12-23", 1);
    expect(progress(id).value).toBe(2);
    expect(() => monthly({ type: "workout_weeks" }, 6)).toThrow("only 5 weeks");
  });
});

describe("keeping goals", () => {
  it("refuses what can't be right", () => {
    const quit = habit("No phone", { type: "quit" });
    expect(() => monthly({ type: "habits", habitIds: [quit] }, 3)).toThrow("a habit to quit");
    expect(() => monthly({ type: "habits", habitIds: [99] }, 3)).toThrow("Unknown habit");
    expect(() => monthly({ type: "habits", habitIds: [] }, 3)).toThrow("Choose at least one");
    expect(() => monthly({ type: "tasks", taskIds: [99] })).toThrow("Unknown task");
    expect(() => monthly({ type: "saved", list: "Nowhere" }, 3)).toThrow("Unknown list");
    const list = { type: "list", listId: inboxId() } as const;
    expect(() => monthly(list)).toThrow("how much");
    expect(() => monthly(list, 0)).toThrow("above 0");
    expect(() => monthly(list, "2.5")).toThrow("whole number");
    expect(() => monthly(list, 3, { period: "2026-11" })).toThrow("That time is over");
    expect(() => monthly(list, 3, { period: "2026-13" })).toThrow("Use a year");
  });

  it("puts a month's goal under its own year's, and lets go when the year moves", () => {
    const list = { type: "list", listId: inboxId() } as const;
    const year = goals.createGoal({ name: "Year", period: "2026", source: list, target: 50 });
    const next = goals.createGoal({ name: "Next year", period: "2027", source: list, target: 50 });
    const month = monthly(list, 5, { yearGoalId: year.id });
    expect(goals.getGoal(year.id).monthGoals.map((goal) => goal.id)).toEqual([month.id]);
    expect(goals.getGoal(month.id).yearGoal).toEqual({ id: year.id, name: "Year" });
    for (const wrong of [next.id, month.id]) expect(() => goals.updateGoal(month.id, { yearGoalId: wrong })).toThrow("its own year");
    expect(() => goals.updateGoal(year.id, { yearGoalId: next.id })).toThrow("its own year");
    goals.updateGoal(year.id, { period: "2028" });
    expect(goals.getGoal(month.id).yearGoal).toBeNull();
  });

  it("changes one thing at a time, and asks for a new target with another kind of source", () => {
    const read = habit();
    const { id } = monthly({ type: "habits", habitIds: [read] }, 12);
    expect(goals.updateGoal(id, { name: "Read more" })).toMatchObject({ name: "Read more", progress: { target: 12 } });
    habits.deleteHabit(read);
    // Its habit is gone, but its name can still change.
    expect(goals.updateGoal(id, { name: "Read" })).toMatchObject({ filledBy: null, progress: { value: 0 } });
    expect(() => goals.updateGoal(id, { source: { type: "trades" } })).toThrow("how much");
    expect(goals.updateGoal(id, { source: { type: "trades" }, target: 40 })).toMatchObject({ source: { type: "trades" }, progress: { target: 40 } });
    const task = tasks.createTask({ title: "One" });
    expect(goals.updateGoal(id, { source: { type: "tasks", taskIds: [task.id] } }).progress.target).toBe(1);
  });

  it("shows the month's first open goal on Today", () => {
    expect(goals.goalOfTheMonth()).toBeNull();
    const list = { type: "list", listId: inboxId() } as const;
    goals.createGoal({ name: "Year", period: "2026", source: list, target: 5 });
    monthly(list, 5, { period: "2027-01" });
    expect(goals.goalOfTheMonth()).toBeNull();
    const first = monthly(list, 1, { name: "First" });
    const second = monthly(list, 5, { name: "Second" });
    expect(goals.goalOfTheMonth()?.name).toBe("First");
    goals.putGoalFirst(second.id);
    expect(goals.goalOfTheMonth()?.name).toBe("Second");
    goals.deleteGoal(second.id);
    tasks.completeTask(tasks.createTask({ title: "Done" }).id);
    // Reached, and nothing else is open: it stays.
    expect(goals.goalOfTheMonth()).toMatchObject({ id: first.id, progress: { state: "done" } });
    goals.restoreGoal(second.id);
    expect(goals.goalOfTheMonth()?.name).toBe("Second");
  });
});

describe("a week of Body", () => {
  it("has both weeks day by day, from the setting's first day", () => {
    syncHealth({ steps: 9000, sleepMinutes: 450, workouts: 1, date: "2026-12-22" });
    syncHealth({ steps: 500, sleepMinutes: 390 });
    syncHealth({ steps: 7000, date: "2026-12-17" });
    const week = body.bodyWeek();
    expect(week).toMatchObject({ from: "2026-12-21", to: "2026-12-27", summary: { sleep: 420, steps: 9000, workouts: 1 }, before: { summary: { sleep: null, steps: 7000, workouts: 0 } } });
    expect(week.days).toHaveLength(7);
    expect(week.days[1]).toEqual({ date: "2026-12-22", sleepMinutes: 450, steps: 9000, workout: true });
    updateSettings(userId, { weekStart: "sunday" });
    expect(body.bodyWeek("2026-12-22").from).toBe("2026-12-20");
    expect(() => body.bodyWeek("2026-12-24")).toThrow("hasn't come yet");
  });
});

describe("the API and Claude", () => {
  it("adds, lists, reads and changes goals, and logs the writes", async () => {
    const token = newToken("write");
    const read = habit();
    habits.setHabitLog(read, "2026-12-22", 1);
    const added = await rest("POST", "/goals", { token, body: { name: "Read 20 days", period: "2026-12", source: { type: "habits", habitIds: [read] }, target: 20 } });
    expect(added.body.goal).toMatchObject({ value: "1", target: "20", percent: 5, state: "open", standing: "On pace", time: "9 days left", filledBy: "Read" });
    const { id } = added.body.goal;
    expect((await rest("PATCH", `/goals/${id}`, { token, body: { target: 10 } })).body.goal.target).toBe("10");
    expect((await rest("GET", "/goals", { token })).body.goals).toHaveLength(1);
    expect((await rest("GET", "/goals?year=2027", { token })).body.goals).toEqual([]);
    expect((await rest("GET", `/goals/${id}`, { token })).body).toMatchObject({ from: "2026-12-01", to: "2026-12-31", feeds: [{ name: "Read", figure: "1 day" }], latest: [{ date: "2026-12-22", amount: "1", what: "Read" }], parts: expect.arrayContaining([{ from: "2026-12-21", to: "2026-12-27", value: "1" }]) });
    expect((await rest("GET", "/goals/99", { token })).status).toBe(404);
    expect((await rest("GET", "/body/week", { token })).body).toMatchObject({ from: "2026-12-21", summary: { workoutDays: 0 } });
    expect(getDb().select().from(activityLog).all().map(({ entity, action, summary }) => [entity, action, summary])).toEqual([
      ["goal", "create", "Added goal “Read 20 days” (2026-12)"],
      ["goal", "update", "Changed goal “Read 20 days” (2026-12)"],
    ]);
  });

  it("keeps a switched-off module's figures from Claude, also inside a goal", async () => {
    const client = await mcpClient(newToken("write"));
    const pnl = monthly({ type: "pnl", currency: "USD", kind: "live" }, 500, { name: "Result" });
    monthly({ type: "habits", habitIds: [habit()] }, 5, { name: "Read" });
    const call = async (name: string, args: object = {}) => {
      const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
      return { error: !!result.isError, text: (result.content as { text: string }[])[0].text };
    };
    expect(JSON.parse((await call("list_goals")).text).goals).toHaveLength(2);
    setClaudeAccess(userId, "trading", false);
    expect(JSON.parse((await call("list_goals")).text).goals.map((goal: { name: string }) => goal.name)).toEqual(["Read"]);
    expect(await call("get_goal_progress", { id: pnl.id })).toMatchObject({ error: true, text: expect.stringContaining("Trading is switched off") });
    expect(await call("add_goal", { name: "T", period: "2026-12", source: { type: "trades" }, target: 3 })).toMatchObject({ error: true });
    setClaudeAccess(userId, "goals", false);
    expect(await call("list_goals")).toMatchObject({ error: true, text: expect.stringContaining("Goals is switched off") });
  });
});
