import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, goals as goalTable, healthDays, settings, tradingRules, users } from "@/db/schema";
import * as body from "@/server/services/body";
import * as goals from "@/server/services/goals";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import { createList, deleteList, inboxId } from "@/server/services/lists";
import * as money from "@/server/services/money";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { getWrapped } from "@/server/services/wrapped";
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

  it("counts trades with every rule kept that he had on their day, and says how many aren't checked", () => {
    const rulesFrom = (iso: string) => getDb().update(tradingRules).set({ createdAt: new Date(iso) }).run();
    getDb().delete(tradingRules).run();
    trading.addListItem({ kind: "rule", name: "No chasing", side: "futures_forex" });
    trading.addListItem({ kind: "rule", name: "Target stays" });
    trading.addListItem({ kind: "rule", name: "Solana only", side: "solana" });
    rulesFrom("2026-12-02T12:00:00Z");
    const mark = (...results: ("followed" | "broken")[]) => ({ rules: results.map((result, i) => ({ rule: ["No chasing", "Target stays"][i], result })) });
    trade("2026-12-01", "10", mark("followed", "followed"));
    const kept = trade("2026-12-02", "-10", mark("followed", "followed"));
    trade("2026-12-03", "10", mark("followed", "broken"));
    const half = trade("2026-12-04", "10", mark("followed"));
    trade("2026-12-05", "10");
    trade("2026-12-05", null, mark("followed", "followed"));
    trade("2026-12-05", "10", { ...mark("followed", "followed"), kind: "paper" });
    const { id } = monthly({ type: "rules_kept", kind: "live" }, 20);
    expect(goals.getGoal(id)).toMatchObject({ filledBy: "live trades with every rule kept", toCheck: 2, withResults: false, progress: { value: 1, target: 20 }, steps: [{ href: `/track/trading/${kept.id}` }] });
    expect(goals.getGoal(id).feeds[1]).toMatchObject({ label: "Not checked yet", figure: "2 trades" });
    trading.updateTrade({ id: half.id, ...mark("followed", "followed") });
    expect(goals.getGoal(id)).toMatchObject({ toCheck: 1, progress: { value: 2 } });

    // A rule added today isn't asked of trades before it, and one archived now still was then.
    trading.addListItem({ kind: "rule", name: "Added later" });
    trading.archiveListItem("rule", trading.tradingLists().rules.find((rule) => rule.name === "Target stays")!.id, true);
    expect(goals.getGoal(id)).toMatchObject({ toCheck: 1, progress: { value: 2 } });
    const today = trade("2026-12-23", "10", { rules: [{ rule: "No chasing", result: "followed" }] });
    expect(goals.getGoal(id)).toMatchObject({ toCheck: 2, progress: { value: 2 } });
    trading.updateTrade({ id: today.id, rules: [{ rule: "No chasing", result: "followed" }, { rule: "Added later", result: "followed" }] });
    expect(goals.getGoal(id)).toMatchObject({ toCheck: 1, progress: { value: 3 } });
  });

  it("takes a goal for rules kept from Claude", async () => {
    const client = await mcpClient(newToken("write"));
    const added = await client.callTool({ name: "add_goal", arguments: { name: "20 trades with every rule kept", period: "2027-01", source: { type: "rules_kept", kind: "paper" }, target: 20 } });
    expect(added.isError).toBeFalsy();
    const { body: listed } = await rest("GET", "/goals?year=2027", { token: newToken("read") });
    expect(listed.goals).toMatchObject([{ source: "rules_kept", target: "20", toCheck: 0, state: "ahead", filledBy: "paper trades with every rule kept" }]);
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
    expect(() => monthly(list, 3, { period: "2026-13" })).toThrow("Use a month");
  });

  it("puts a month's goal under its own year's, and lets go when the year moves", () => {
    const list = { type: "list", listId: inboxId() } as const;
    const year = goals.createGoal({ name: "Year", period: "2026", source: list, target: 50 });
    const next = goals.createGoal({ name: "Next year", period: "2027", source: list, target: 50 });
    const month = monthly(list, 5, { yearGoalId: year.id });
    expect(goals.getGoal(year.id).monthGoals.map((goal) => goal.id)).toEqual([month.id]);
    expect(goals.getGoal(month.id).yearGoal).toEqual({ id: year.id, name: "Year" });
    for (const wrong of [next.id, month.id]) expect(() => goals.updateGoal(month.id, { yearGoalId: wrong })).toThrow("a longer one");
    expect(() => goals.updateGoal(year.id, { yearGoalId: next.id })).toThrow("a longer one");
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
    expect(week.days[1]).toEqual({ date: "2026-12-22", sleepMinutes: 450, sleepEstimated: false, steps: 9000, workout: true });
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

describe("profit", () => {
  const entry = (listId: number, kind: "income" | "expense", amount: string, more: Partial<money.EntryInput> = {}) => money.createEntry({ kind, amount, currency: "EUR", listId, date: "2026-12-10", note: "", ...more });

  it("goes by the list, unless the entry says otherwise, in one currency", () => {
    const selling = money.createMoneyList({ name: "Reselling", colour: "violet", countsAsProfit: true }).id;
    entry(selling, "income", "305");
    entry(selling, "expense", "200");
    entry(selling, "expense", "9.99", { profit: false });
    entry(1, "expense", "27.88", { profit: true });
    entry(1, "income", "50", { note: "Lunch money" });
    entry(selling, "income", "20", { currency: "USD" });
    entry(selling, "income", "80", { date: "2026-11-30" });
    const all = monthly({ type: "profit" }, "300");
    expect(all.progress).toMatchObject({ value: 7712, target: 30000 });
    expect(monthly({ type: "profit", list: "Reselling" }, "300").progress.value).toBe(10500);

    const card = goals.profitCard()!;
    expect(card.month).toMatchObject({ net: 7712, others: [{ currency: "USD", net: 2000 }], goal: { id: all.id, seen: false } });
    expect(card.month.lists.map(({ list, net }) => [list.name, net])).toEqual([["Personal", -2788], ["Reselling", 10500]]);
    expect(card.year).toMatchObject({ net: 15712, goal: null });
    goals.markReachedSeen(all.id);
    expect(goals.profitCard()!.month.goal!.seen).toBe(true);
  });

  it("isn't on the Money page until something counts", () => {
    entry(1, "expense", "5");
    expect(goals.profitCard()).toBeNull();
  });

  it("is said by Claude, but never over Egor", async () => {
    const token = newToken("write");
    const { entry: added } = (await rest("POST", "/money/entries", { token, body: { amount: "12", note: "Shipping", profit: true } })).body;
    expect(added.profit).toBe(true);
    const own = entry(1, "expense", "8", { profit: false }).id;
    const income = entry(1, "income", "40").id;
    const { body } = await rest("POST", "/money/entries/categories", { token, body: { entries: [{ id: added.id, profit: false }, { id: own, profit: true }, { id: income, profit: true }] } });
    expect(body.entries.map((one: { profit: boolean; profitSaidBy: string }) => [one.profit, one.profitSaidBy])).toEqual([[false, "claude"], [false, "egor"], [true, "claude"]]);
    expect((await rest("POST", "/money/entries/categories", { token, body: { entries: [{ id: own }] } })).status).toBe(400);
    const summary = (await rest("GET", "/money/summary", { token })).body;
    expect(summary.profit).toEqual([{ currency: "EUR", profit: "€40.00", cameIn: "€40.00", spent: "€0.00" }]);
    expect(summary.lists[0].countsAsProfit).toBe(false);
    // Saved again in the app without touching the switch, it stays Claude's.
    money.updateEntry(income, { kind: "income", amount: "45", currency: "EUR", listId: 1, date: "2026-12-10", note: "" });
    expect(money.getEntry(income)).toMatchObject({ profit: true, profitBy: "claude" });
  });

  it("is read from a statement's Profit column, for Claude only", async () => {
    const csv = "Date,Description,Amount,Currency,Profit\n2026-12-01,Sold a jacket,40,EUR,yes\n2026-12-02,Tesco,-10,EUR,no\n2026-12-03,Unknown,-5,EUR,";
    await rest("POST", "/money/statement", { token: newToken("write"), body: { csv, commit: true } });
    expect(money.entriesBetween({ from: "2026-12-01", to: "2026-12-03" }).map(({ note, profit, profitBy }) => [note, profit, profitBy])).toEqual([["Unknown", false, null], ["Tesco", false, "claude"], ["Sold a jacket", true, "claude"]]);
  });
});

describe("a goal that repeats", () => {
  const all = () => goals.listGoals().map(({ name, period, repeats, yearGoalId }) => ({ name, period, repeats, yearGoalId }));

  it("is added again for each new month, once, and keeps its parent while it fits", () => {
    const year = goals.createGoal({ name: "Read", period: "2026", source: { type: "habits", habitIds: [habit()] }, target: 200 }).id;
    const list = money.createMoneyList({ name: "Trading", colour: "violet", countsAsProfit: true }).id;
    goals.createGoal({ name: "Profit", period: "2026-12", source: { type: "profit" }, target: "300", repeats: true, yearGoalId: year });
    expect(goals.renewGoals()).toBe(0);
    // The server was off for a month: January still gets its own.
    vi.setSystemTime(new Date("2027-02-03T12:00:00Z"));
    expect(goals.renewGoals()).toBe(2);
    expect(goals.renewGoals()).toBe(0);
    expect(all().filter(({ name }) => name === "Profit")).toEqual([
      { name: "Profit", period: "2026-12", repeats: false, yearGoalId: year },
      { name: "Profit", period: "2027-01", repeats: false, yearGoalId: null },
      { name: "Profit", period: "2027-02", repeats: true, yearGoalId: null },
    ]);
    money.createEntry({ kind: "income", amount: "300", currency: "EUR", listId: list, date: "2027-01-20", note: "" });
    const january = goals.listGoals("2027-01")[0];
    expect(january.progress).toMatchObject({ state: "done", target: 30000, reachedOn: "2027-01-20" });
    expect(goals.getGoal(january.id).followedBy).toMatchObject({ period: "2027-02" });
  });

  it("stops when it's switched off or deleted, and isn't for tasks", () => {
    const off = monthly({ type: "workout_weeks" }, 5, { name: "Train", repeats: true }).id;
    const gone = monthly({ type: "profit" }, "300", { repeats: true }).id;
    goals.updateGoal(off, { repeats: false });
    goals.deleteGoal(gone);
    vi.setSystemTime(new Date("2027-01-04T12:00:00Z"));
    expect(goals.renewGoals()).toBe(0);
    const task = tasks.createTask({ title: "Pack" }).id;
    expect(() => monthly({ type: "tasks", taskIds: [task] }, undefined, { repeats: true, period: "2027-01" })).toThrow("can't repeat");
  });

  it("takes fewer weeks when the month has fewer", () => {
    monthly({ type: "workout_weeks" }, 5, { repeats: true });
    vi.setSystemTime(new Date("2027-01-04T12:00:00Z"));
    goals.renewGoals();
    expect(goals.listGoals("2027-01")[0].progress.target).toBe(4);
  });
});

describe("a long goal", () => {
  const LONG = "2026-12/2029-06";
  const steps = (more: Partial<goals.GoalInput> = {}) => goals.createGoal({ name: "Move abroad", period: LONG, source: { type: "steps" }, ...more }).id;

  it("fills itself over its whole time, like the others", () => {
    const saved = goals.createGoal({ name: "Save", period: "2026-03/2027-02", source: { type: "saved", list: 1 }, target: "1000" });
    money.createEntry({ kind: "income", amount: "250", currency: "EUR", listId: 1, date: "2026-03-01", note: "" });
    money.createEntry({ kind: "income", amount: "99", currency: "EUR", listId: 1, date: "2026-02-28", note: "" });
    const { progress } = goals.getGoal(saved.id);
    expect(progress).toMatchObject({ value: 25000, state: "open" });
    expect(progress.bars).toHaveLength(12);
  });

  it("is 12 months to 10 years, doesn't repeat, and only it has its own steps", () => {
    for (const period of ["2026-12/2027-10", "2026-12/2036-12", "2027-01/2026-01", "2026-12/2029-13"]) expect(() => steps({ period }), period).toThrow();
    expect(() => steps({ repeats: true })).toThrow("can repeat");
    expect(() => steps({ period: "2027" })).toThrow("its own steps");
    expect(() => goals.addMilestone(monthly({ type: "workout_weeks" }, 4).id, { name: "Pack" })).toThrow("own steps");
  });

  it("counts its steps and the goals that are part of it, and is reached when he says so", () => {
    const id = steps();
    expect(goals.getGoal(id)).toMatchObject({ progress: { value: 0, target: 0, state: "open" }, nextStep: null });
    const passport = goals.addMilestone(id, { name: "Get the passport", byMonth: "2026-11" });
    const flat = goals.addMilestone(id, { name: "Find a flat" });
    expect(goals.getGoal(id).nextStep).toMatchObject({ name: "Get the passport", late: true });
    goals.updateMilestone(passport.id, { done: true });
    const task = tasks.createTask({ title: "Ask about visas" }).id;
    const small = goals.createGoal({ name: "Visas", period: "2026-12", source: { type: "tasks", taskIds: [task] }, yearGoalId: id }).id;
    expect(goals.getGoal(id)).toMatchObject({ progress: { value: 1, target: 3 }, nextStep: { name: "Find a flat" } });
    tasks.completeTask(task);
    goals.updateMilestone(flat.id, { done: true });
    // All ticked, and still not done by itself.
    expect(goals.getGoal(id)).toMatchObject({ progress: { value: 3, target: 3, state: "open" }, monthGoals: [{ id: small }] });
    expect(goals.updateGoal(id, { reached: true }).progress).toMatchObject({ state: "done", reachedOn: "2026-12-23" });
    expect(goals.updateGoal(id, { reached: false }).progress.state).toBe("open");
    expect(() => goals.updateGoal(small, { reached: true })).toThrow("own steps");
    goals.deleteMilestone(flat.id);
    expect(goals.getGoal(id).milestones.map(({ name }) => name)).toEqual(["Get the passport"]);
    goals.restoreMilestone(flat.id);
    goals.reorderMilestones(id, [flat.id, passport.id]);
    expect(goals.getGoal(id).milestones.map(({ name }) => name)).toEqual(["Find a flat", "Get the passport"]);
  });

  it("holds a month's and a year's goal, and lets go of what a new time no longer has", () => {
    const id = steps();
    const own = habit();
    const part = (period: string) => goals.createGoal({ name: period, period, source: { type: "habits", habitIds: [own] }, target: 5, yearGoalId: id }).id;
    const [month, year, late] = [part("2027-03"), part("2027"), part("2029-05")];
    // 2026 began before the goal did.
    expect(() => part("2026")).toThrow("a longer one");
    goals.updateGoal(id, { period: "2027-01/2028-06" });
    expect(goals.getGoal(id).monthGoals.map((one) => one.id)).toEqual([year, month]);
    expect(goals.getGoal(late).yearGoalId).toBeNull();
    // A smaller one moves with its parent while it fits.
    expect(goals.updateGoal(month, { period: "2027-04" }).yearGoalId).toBe(id);
    expect(goals.updateGoal(month, { period: "2029-04" }).yearGoalId).toBeNull();
  });

  it("says when a hidden trading result would show through its count", () => {
    const id = steps();
    expect(goals.getGoal(id).withResults).toBe(false);
    goals.createGoal({ name: "Paper", period: "2026-12", source: { type: "pnl", currency: "USD", kind: "paper" }, target: "100", yearGoalId: id });
    expect(goals.getGoal(id).withResults).toBe(true);
  });

  it("is in every year it runs in for Claude, and in Wrapped only in the one it was reached", () => {
    const id = steps({ period: "2025-06/2027-06" });
    goals.updateGoal(id, { reached: true });
    for (const year of ["2025", "2026", "2027"]) expect(goals.goalsOfYear(year).map((one) => one.id)).toEqual([id]);
    expect(goals.goalsOfYear("2028")).toEqual([]);
    vi.setSystemTime(new Date("2027-12-28T12:00:00Z"));
    expect(["2025", "2026", "2027"].map((year) => getWrapped(year).goals.all.length)).toEqual([0, 1, 0]);
  });

  it("works through the API, with the Goals switch", async () => {
    const token = newToken("write");
    const { goal } = (await rest("POST", "/goals", { token, body: { name: "Move abroad", period: LONG, source: { type: "steps" } } })).body;
    expect(goal).toMatchObject({ kind: "long", from: "2026-12-01", to: "2029-06-30", percent: 0, standing: "No steps yet", time: "2 years, 6 months left" });
    const { step } = (await rest("POST", `/goals/${goal.id}/steps`, { token, body: { name: "Passport", byMonth: "2027-09" } })).body;
    const client = await mcpClient(token);
    await client.callTool({ name: "update_goal_step", arguments: { id: step.id, done: true } });
    const full = (await rest("GET", `/goals/${goal.id}`, { token })).body;
    expect(full).toMatchObject({ goal: { standing: "All steps done", value: "1" }, milestones: [{ name: "Passport", byMonth: "2027-09", doneOn: "2026-12-23", late: false }] });
    expect((await rest("PATCH", `/goals/${goal.id}`, { token, body: { reached: true } })).body.goal.state).toBe("done");
    expect((await rest("DELETE", `/goal-steps/${step.id}`, { token })).status).toBe(200);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(expect.arrayContaining(["Added the step “Passport”", "Ticked the step “Passport”", "Deleted a goal's step"]));
    setClaudeAccess(userId, "goals", false);
    expect(await client.callTool({ name: "add_goal_step", arguments: { id: goal.id, name: "No" } })).toMatchObject({ isError: true });
  });
});
