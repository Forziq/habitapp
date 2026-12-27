import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habitLogs, habits as habitsTable } from "@/db/schema";
import { habitHistory, habitOverview } from "@/server/services/habit-stats";
import * as habits from "@/server/services/habits";
import * as lists from "@/server/services/lists";
import { search } from "@/server/services/search";
import * as tasks from "@/server/services/tasks";
import { freshDb, newToken, rest } from "./helpers";

const TODAY = "2026-12-13"; // a Sunday

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});
afterEach(() => vi.useRealTimers());

/** A habit added on `since` with the given values logged. */
function habit(input: habits.HabitInput, since: string, values: Record<string, number>): number {
  const { id } = habits.createHabit(input);
  getDb().update(habitsTable).set({ createdAt: new Date(`${since}T12:00:00Z`) }).where(eq(habitsTable.id, id)).run();
  for (const [date, value] of Object.entries(values)) getDb().insert(habitLogs).values({ habitId: id, date, value }).run();
  return id;
}

describe("habitOverview", () => {
  it("adds up this week, last week and 30 days over the active habits", () => {
    habit({ name: "Read" }, "2026-11-30", { "2026-12-01": 1, "2026-12-07": 1, "2026-12-08": 1, "2026-12-09": 1 });
    const archived = habit({ name: "Old" }, "2026-11-30", {});
    habits.setHabitArchived(archived, true);

    const overview = habitOverview(TODAY, "monday");
    // Today is still open, so it isn't counted as missed.
    expect(overview.thisWeek).toMatchObject({ done: 3, due: 6, percent: 50, change: 50 - 14 });
    expect(overview.last30).toEqual({ done: 4, due: 13, percent: 31 });
    expect(overview.thisWeek.days.map((d) => d.done)).toEqual([1, 1, 1, 0, 0, 0, 0]);
    expect(overview.thisWeek.perDay).toBeCloseTo(3 / 7);
    expect(overview.habits.map((h) => h.name)).toEqual(["Read", "Old"]);
  });

  it("follows the week start setting", () => {
    habit({ name: "Read" }, "2026-11-30", { "2026-12-12": 1, [TODAY]: 1 });
    const { habits: cards, thisWeek } = habitOverview(TODAY, "sunday");
    expect(cards[0].week[0].date).toBe(TODAY);
    expect(thisWeek).toMatchObject({ done: 1, due: 1, percent: 100 });
  });

  it("has no percentages without habits", () => {
    expect(habitOverview(TODAY, "monday")).toMatchObject({ habits: [], thisWeek: { percent: null, change: null, perDay: 0 }, last30: { percent: null } });
  });
});

describe("habitHistory", () => {
  it("gives a count habit's averages, days and weeks", () => {
    const id = habit({ name: "Water", type: "count", target: 8, unit: "glasses" }, "2026-12-10", {
      "2026-12-10": 8,
      "2026-12-11": 4,
      [TODAY]: 2,
    });
    const history = habitHistory(id, TODAY, "monday");
    expect(history).toMatchObject({ since: "2026-12-10", average: 4, timesDone: 1, loggedDays: 3, last30: { done: 1, due: 3, percent: 33 } });
    expect(history.days).toHaveLength(30);
    expect(history.days.slice(-4).map((d) => d.state)).toEqual(["done", "part", "missed", "part"]);
    expect(history.days[0].state).toBe("off");
    expect(history.weeks).toHaveLength(12);
  });

  it("starts from the first log when that's older than the habit", () => {
    const id = habit({ name: "Read" }, "2026-12-10", { "2026-12-01": 1 });
    expect(habitHistory(id, TODAY, "monday").since).toBe("2026-12-01");
  });
});

describe("search", () => {
  beforeEach(() => {
    const { id: work } = lists.createList("Work reading");
    habits.createHabit({ name: "Read 20 pages" });
    habits.setHabitArchived(habits.createHabit({ name: "Read news" }).id, true);
    tasks.createTask({ title: "Return books", notes: "Already READ", listId: work });
    tasks.completeTask(tasks.createTask({ title: "Read the lease" }).id);
  });

  it("finds active habits, open tasks and lists whatever the case", () => {
    const found = search(" rEaD ");
    expect(found.habits.map((h) => h.name)).toEqual(["Read 20 pages"]);
    expect(found.tasks.map((t) => t.title)).toEqual(["Return books"]);
    expect(found.lists.map((l) => l.name)).toEqual(["Work reading"]);
  });

  it("treats wildcards as plain text and an empty search as nothing", () => {
    expect(search("%")).toEqual({ habits: [], tasks: [], lists: [], books: [], media: [], perfumes: [], reading: [], people: [], brain: [] });
    expect(search("  ")).toEqual({ habits: [], tasks: [], lists: [], books: [], media: [], perfumes: [], reading: [], people: [], brain: [] });
  });
});

describe("over the API", () => {
  it("serves both to a read token", async () => {
    const token = newToken("read");
    const id = habit({ name: "Read 20 pages" }, "2026-12-12", { "2026-12-12": 1 });
    const stats = await rest("GET", `/habits/${id}/stats`, { token });
    expect(stats.status).toBe(200);
    expect(stats.body).toMatchObject({ since: "2026-12-12", timesDone: 1, last30: { done: 1, due: 1, percent: 100 } });
    expect(stats.body.days).toHaveLength(30);

    const found = await rest("GET", "/search?q=read", { token });
    expect(found.body.habits).toEqual([{ id, name: "Read 20 pages" }]);
    expect((await rest("GET", "/search", { token })).status).toBe(400);
    expect((await rest("GET", "/habits/999/stats", { token })).status).toBe(404);
  });
});
