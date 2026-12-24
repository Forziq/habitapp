import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { brainItems, settings, tasks as taskTable, users } from "@/db/schema";
import { addDays } from "@/lib/day";
import { addBrainItem } from "@/server/services/brain";
import * as goals from "@/server/services/goals";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import { addMedia } from "@/server/services/media-items";
import * as money from "@/server/services/money";
import { setClaudeAccess } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import * as trading from "@/server/services/trading";
import { getWrapped, wrappedYears } from "@/server/services/wrapped";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const NOW = new Date("2026-12-24T19:30:00Z");
let userId: number;

/** Runs something as if it were that day at noon. */
function on<T>(date: string, run: () => T): T {
  vi.setSystemTime(new Date(`${date}T12:00:00Z`));
  const result = run();
  vi.setSystemTime(NOW);
  return result;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId }).run();
  return () => void vi.useRealTimers();
});

const tick = (id: number, from: string, days: number) => {
  for (let i = 0; i < days; i++) habits.setHabitLog(id, addDays(from, i), 1);
};
const trade = (day: string, pnl: string, more: Partial<trading.TradeInput> = {}) =>
  trading.createTrade({ instrument: "MES", direction: "long", entryAt: `${day} 15:00`, exitAt: `${day} 15:30`, entryPrice: "6000", size: 1, pnl, fees: "0", kind: "paper", ...more });

describe("a year", () => {
  it("has no cards when nothing was logged", () => {
    expect(getWrapped()).toMatchObject({ period: "2026", from: "2026-01-01", to: "2026-12-31", cards: [], habits: null, tasksDone: 0, bestMonth: null, streak: null, trading: [], rules: null, money: null, lessons: null, sleep: null, goals: { done: 0, all: [] } });
    expect(wrappedYears()).toEqual([]);
  });

  it("only opens in December", () => {
    expect(() => getWrapped("2027")).toThrow("from December 2027");
    expect(() => getWrapped("2027-01")).toThrow("a month that has begun");
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    expect(() => getWrapped("2026")).toThrow("from December 2026");
    expect(getWrapped().period).toBe("2025");
    expect(getWrapped("2026-11").cards).toEqual([]);
  });

  it("counts ticks, and finds the best month and the longest streak", () => {
    const read = on("2026-10-01", () => habits.createHabit({ name: "Read" }).id);
    const run = on("2026-10-01", () => habits.createHabit({ name: "Run", schedule: "weekly", perWeek: 1 }).id);
    tick(read, "2026-10-01", 10);
    tick(read, "2026-11-01", 24);
    for (const day of ["2026-10-07", "2026-10-14", "2026-10-21", "2026-10-28"]) habits.setHabitLog(run, day, 1);
    const { habits: part, bestMonth, streak, cards } = getWrapped();
    expect(part!.ticks).toBe(38);
    expect(part!.months.filter(({ due }) => due > 0).map(({ month }) => month)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(bestMonth!.month).toBe("2026-11");
    // Four weeks are longer than 24 days.
    expect(streak).toMatchObject({ name: "Run", length: 4, unit: "week", from: "2026-10-05", to: "2026-11-01" });
    expect(cards).toEqual(["total", "best_month", "streak", "rings"]);
    expect(part!.days).toHaveLength(365);
  });

  it("still counts a habit that was archived since", () => {
    const old = on("2026-03-01", () => habits.createHabit({ name: "Old" }).id);
    on("2026-04-10", () => {
      tick(old, "2026-03-01", 31);
      habits.setHabitArchived(old, true);
    });
    const { habits: part, streak } = getWrapped();
    expect(part).toMatchObject({ ticks: 31, done: 31, due: 31, percent: 100 });
    expect(streak).toMatchObject({ name: "Old", length: 31 });
  });

  it("keeps each side of trading apart, with the best setup out of those with enough trades", () => {
    for (let i = 0; i < 10; i++) trade(addDays("2026-06-01", i), "10", { setup: "Break" });
    trade("2026-06-15", "900", { setup: "Lucky" });
    trade("2026-06-16", "-40", { kind: "live" });
    trade("2025-06-16", "500");
    const { trading: sides } = getWrapped();
    expect(sides).toHaveLength(1);
    expect(sides[0]).toMatchObject({ kind: "paper", currency: "USD", stats: { overall: { trades: 11, net: 1000_00 } }, bestSetup: { label: "Break", net: 100_00 } });
    expect(wrappedYears()).toEqual(["2026", "2025"]);
  });

  it("adds up money by list, goals, workouts, titles, tasks and lessons", () => {
    const [list] = money.moneyListItems();
    const entry = (kind: "expense" | "income", amount: number, date: string) => money.createEntry({ kind, amount, currency: "EUR", listId: list.id, date, note: "" });
    entry("expense", 30, "2026-02-01");
    entry("income", 100, "2026-07-01");
    entry("expense", 7, "2025-07-01");
    const { id } = on("2026-08-02", () => tasks.createTask({ title: "Book the ferry" }));
    getDb().update(taskTable).set({ createdAt: new Date("2026-08-02T12:00:00Z") }).run();
    on("2026-08-03", () => tasks.completeTask(id));
    goals.createGoal({ name: "Ferry", period: "2026", source: { type: "tasks", taskIds: [id] } });
    goals.createGoal({ name: "Next year", period: "2027", source: { type: "tasks", taskIds: [id] } });
    syncHealth({ date: "2026-12-20", workouts: 1, sleepMinutes: 480 });
    addMedia({ kind: "film", title: "Good", status: "done", rating: 5 });
    addMedia({ kind: "book", title: "Fine", status: "done", rating: 3 });
    addBrainItem({ kind: "lesson", text: "Wait for the close" });
    const older = addBrainItem({ kind: "lesson", text: "Sleep first" });
    getDb().update(brainItems).set({ stillTrueCount: 2, createdAt: new Date("2026-05-01T12:00:00Z") }).where(eq(brainItems.id, older.id)).run();
    const found = getWrapped();
    expect(found.money).toMatchObject({ currency: "EUR", total: { expense: 3000, income: 10000 }, lists: [{ list: { name: list.name }, expense: 3000, income: 10000 }] });
    expect(found).toMatchObject({ tasksDone: 1, goals: { done: 1, all: [{ name: "Ferry" }] }, workouts: { days: 1 }, sleep: { nights: 1 }, lessons: { count: 2, held: { text: "Sleep first", stillTrueCount: 2 } } });
    expect(found.workouts.months.at(-1)).toEqual({ month: "2026-12", days: 1 });
    expect(found.media.items.map(({ title }) => title)).toEqual(["Good", "Fine"]);
    expect(found.cards).toEqual(["total", "workouts", "goals", "money", "media", "lessons", "rings"]);
  });
});

describe("a month", () => {
  it("is four cards at most, and has no best month", () => {
    const read = on("2026-11-01", () => habits.createHabit({ name: "Read" }).id);
    tick(read, "2026-11-20", 20);
    trade("2026-12-02", "50");
    addMedia({ kind: "film", title: "Good", status: "done", rating: 5 });
    const { cards, bestMonth, streak, habits: part } = getWrapped("2026-12");
    expect(cards).toEqual(["total", "streak", "media", "rings"]);
    expect(bestMonth).toBeNull();
    // It began in November.
    expect(streak).toMatchObject({ length: 20, from: "2026-11-20", to: "2026-12-09" });
    expect(part!.days).toHaveLength(31);
  });
});

describe("over REST and MCP", () => {
  it("reads a year or a month", async () => {
    trade("2026-06-16", "40");
    const token = newToken("read");
    const year = await rest("GET", "/wrapped", { token });
    expect(year.status).toBe(200);
    expect(year.body).toMatchObject({ period: "2026", soFar: true, habits: null, tasksDone: 0, trading: [{ side: "futures_forex", kind: "paper", overall: { net: "40.00" }, bestSetup: null }], money: null, media: null });
    expect((await rest("GET", "/wrapped?month=2026-11", { token })).body).toMatchObject({ period: "2026-11", soFar: false, trading: null });
    expect((await rest("GET", "/wrapped?year=2027", { token })).status).toBe(400);
    expect((await rest("GET", "/wrapped?year=2026&month=2026-11", { token })).status).toBe(400);
  });

  it("leaves out what is switched off for Claude", async () => {
    const read = on("2026-12-01", () => habits.createHabit({ name: "Read" }).id);
    tick(read, "2026-12-01", 5);
    trade("2026-12-02", "50");
    const client = await mcpClient(newToken("read"));
    const call = async () => JSON.parse(((await client.callTool({ name: "get_wrapped", arguments: { month: "2026-12" } })) as { content: { text: string }[] }).content[0].text);
    expect(await call()).toMatchObject({ habits: { ticks: 5, longestStreak: { name: "Read", length: 5 } }, trading: [{ overall: { net: "50.00" } }] });
    for (const name of ["habits", "tasks", "trading"] as const) setClaudeAccess(userId, name, false);
    expect(await call()).toMatchObject({ habits: null, workoutDays: null, tasksDone: null, trading: null });
    await client.close();
  });
});
