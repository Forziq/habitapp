import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asc } from "drizzle-orm";
import { getDb } from "@/db/client";
import { activityLog, habitLogs } from "@/db/schema";
import { createClass } from "@/server/services/classes";
import * as habits from "@/server/services/habits";
import { syncHealth } from "@/server/services/health";
import { findHabitByName, logHabitByName, whatsLeft } from "@/server/services/shortcuts";
import { createTask } from "@/server/services/tasks";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Wed 16 Dec 2026, noon in Dublin (UTC+0 in winter).
const NOW = "2026-12-16T12:00:00Z";
const TODAY = "2026-12-16";
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  at(NOW);
});
afterEach(() => vi.useRealTimers());

const rows = () => getDb().select().from(habitLogs).orderBy(asc(habitLogs.habitId), asc(habitLogs.date)).all();
const day = (id: number, date = TODAY) => rows().find((r) => r.habitId === id && r.date === date);

describe("linking a habit to Health", () => {
  it("needs a threshold, keeps it within the metric's range and drops it for quit habits", () => {
    expect(() => habits.createHabit({ name: "Walk", healthMetric: "steps" })).toThrow("how much Health has to show");
    expect(() => habits.createHabit({ name: "Sleep", healthMetric: "sleepMinutes", healthThreshold: 2000 })).toThrow("At most 1,440 min asleep");
    expect(habits.createHabit({ name: "Smoking", type: "quit", healthMetric: "steps", healthThreshold: 10 })).toMatchObject({ healthMetric: null, healthThreshold: null });
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    expect(walk).toMatchObject({ healthMetric: "steps", healthThreshold: 8000 });
    expect(habits.updateHabit(walk.id, { healthMetric: null })).toMatchObject({ healthMetric: null, healthThreshold: null });
  });
});

describe("syncHealth", () => {
  it("ticks linked habits that reach their goal, with source health", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    const water = habits.createHabit({ name: "Steps goal", type: "count", target: 10, unit: "k", healthMetric: "steps", healthThreshold: 10_000 });
    const sleep = habits.createHabit({ name: "Sleep", healthMetric: "sleepMinutes", healthThreshold: 420 });
    habits.createHabit({ name: "Read" });

    const result = syncHealth({ steps: 8214.6, sleepMinutes: 400 });
    expect(result).toEqual({ date: TODAY, ticked: ["Walk"], notYet: ["Steps goal", "Sleep"], keptManual: [], text: "Ticked Walk. Not there yet: Steps goal and Sleep." });
    expect(rows()).toEqual([{ habitId: walk.id, date: TODAY, value: 1, status: "done", note: "", source: "health" }]);
    expect(habits.getHabit(walk.id)).toMatchObject({ doneToday: true, fromHealthToday: true });

    // Later in the day: more steps. A count habit gets its whole target.
    expect(syncHealth({ steps: 12_000 }).ticked).toEqual(["Walk", "Steps goal"]);
    expect(day(water.id)).toMatchObject({ value: 10, source: "health" });
    expect(day(sleep.id)).toBeUndefined();
  });

  it("takes back its own tick when the figure drops, and leaves metrics that weren't sent alone", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    const sleep = habits.createHabit({ name: "Sleep", healthMetric: "sleepMinutes", healthThreshold: 420 });
    syncHealth({ steps: 9000, sleepMinutes: 480 });
    syncHealth({ steps: 100 });
    expect(day(walk.id)).toBeUndefined();
    expect(day(sleep.id)).toMatchObject({ value: 1, source: "health" });
  });

  it("never changes a day the user set, skipped or cleared", () => {
    const count = habits.createHabit({ name: "Walks", type: "count", target: 3, healthMetric: "workouts", healthThreshold: 1 });
    const skip = habits.createHabit({ name: "Run", healthMetric: "workouts", healthThreshold: 1 });
    const cleared = habits.createHabit({ name: "Gym", healthMetric: "workouts", healthThreshold: 1 });
    habits.setHabitLog(count.id, TODAY, 1);
    habits.skipDay(skip.id, TODAY);
    syncHealth({ workouts: 1 });
    habits.setHabitLog(cleared.id, TODAY, 0); // unticks what Health ticked

    const again = syncHealth({ workouts: 2 });
    expect(again.keptManual).toEqual(["Walks", "Run", "Gym"]);
    expect(again.text).toBe("Left as you set them: Walks, Run and Gym.");
    expect(day(count.id)).toMatchObject({ value: 1, source: "manual" });
    expect(day(skip.id)).toMatchObject({ status: "skipped", source: "manual" });
    expect(day(cleared.id)).toMatchObject({ value: 0, source: "manual" });
    expect(habits.getHabit(cleared.id).doneToday).toBe(false);
  });

  it("ticks a day that only has a note, and keeps the note", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    habits.setCheckinNote(walk.id, TODAY, "Rainy");
    syncHealth({ steps: 8000 });
    expect(day(walk.id)).toMatchObject({ value: 1, note: "Rainy", source: "health" });
    syncHealth({ steps: 10 });
    expect(day(walk.id)).toMatchObject({ value: 0, note: "Rainy" });
  });

  it("a manual tick takes over a Health tick", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    syncHealth({ steps: 9000 });
    habits.setHabitLog(walk.id, TODAY, 1);
    expect(day(walk.id)).toMatchObject({ source: "manual" });
    expect(syncHealth({ steps: 0 }).keptManual).toEqual(["Walk"]);
  });

  it("skips archived habits and says when nothing is linked", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    habits.setHabitArchived(walk.id, true);
    expect(syncHealth({ steps: 9000 }).text).toBe("Got it. No habit is linked to that yet.");
    expect(rows()).toEqual([]);
  });

  it("fills in an earlier day, but not the future, not more than a week back and not with nothing", () => {
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    syncHealth({ date: "2026-12-09", steps: 9000 });
    expect(day(walk.id, "2026-12-09")).toMatchObject({ value: 1, source: "health" });
    expect(() => syncHealth({ date: "2026-12-17", steps: 1 })).toThrow("hasn't come yet");
    expect(() => syncHealth({ date: "2026-12-08", steps: 1 })).toThrow("last 7 days");
    expect(() => syncHealth({ date: TODAY })).toThrow("at least one");
    expect(() => syncHealth({ steps: -1 })).toThrow();
  });

  it("counts after midnight for the app's day", () => {
    at("2026-12-17T01:30:00Z"); // before the 04:00 day end
    const walk = habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    expect(syncHealth({ steps: 9000 }).date).toBe(TODAY);
    expect(day(walk.id)).toBeDefined();
  });
});

describe("finding a habit by name", () => {
  const list = () => habits.listHabits(TODAY);
  it("matches the same name first, then the start, then a part, then a name inside what was said", () => {
    habits.createHabit({ name: "Read", emoji: "📖" });
    habits.createHabit({ name: "Reading notes" });
    habits.createHabit({ name: "💧 Water" });
    habits.createHabit({ name: "Café time" });
    expect(findHabitByName("read", list()).name).toBe("Read");
    expect(findHabitByName("Reading", list()).name).toBe("Reading notes");
    expect(findHabitByName("water", list()).name).toBe("💧 Water");
    expect(findHabitByName("cafe", list()).name).toBe("Café time");
    expect(findHabitByName("notes", list()).name).toBe("Reading notes");
    expect(findHabitByName("drink water", list()).name).toBe("💧 Water");
    expect(() => findHabitByName("rea", list())).toThrow("“rea” could be “Read” or “Reading notes”. Say which.");
    expect(() => findHabitByName("guitar", list())).toThrow("No habit called “guitar”.");
    expect(() => findHabitByName(" !! ", list())).toThrow("Say which habit.");
  });

  it("leaves archived habits out", () => {
    habits.setHabitArchived(habits.createHabit({ name: "Read" }).id, true);
    expect(() => findHabitByName("read", list())).toThrow("No habit called");
  });
});

describe("logHabitByName", () => {
  it("ticks, adds to a count, fills a timed habit and refuses quit habits", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, "2026-12-15", 1);
    habits.createHabit({ name: "Water", type: "count", target: 8, unit: "glasses" });
    habits.createHabit({ name: "Guitar", type: "duration", target: 30 });
    habits.createHabit({ name: "No phone in bed", type: "quit" });

    expect(logHabitByName("read", undefined, TODAY, TODAY).text).toBe("Read done. 2 days in a row.");
    expect(logHabitByName("read", undefined, TODAY, TODAY).text).toBe("Read was already done.");
    expect(logHabitByName("water", undefined, TODAY, TODAY)).toMatchObject({ value: 1, text: "Water: 1 of 8 glasses." });
    expect(logHabitByName("water", 7, TODAY, TODAY).text).toBe("Water: 8 of 8 glasses. Done for today.");
    expect(logHabitByName("guitar", 10, TODAY, TODAY).text).toBe("Guitar: 10 of 30 min.");
    expect(logHabitByName("guitar", undefined, TODAY, TODAY).text).toBe("Guitar: 30 of 30 min. Done for today.");
    expect(logHabitByName("water", 2, "2026-12-14", TODAY).text).toBe("Water: 2 of 8 glasses for Mon 14 Dec.");
    expect(() => logHabitByName("no phone", undefined, TODAY, TODAY)).toThrow("is a quit habit");
  });
});

describe("whatsLeft", () => {
  it("lists what's left with progress, the tasks due and the next class", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.createHabit({ name: "Water", type: "count", target: 8, unit: "glasses" });
    habits.createHabit({ name: "Run", schedule: "weekly", perWeek: 3 });
    habits.setHabitLog(read.id, TODAY, 1);
    createTask({ title: "Buy milk", dueDate: "2026-12-15" });
    createTask({ title: "Hand in essay", dueDate: TODAY, dueTime: "17:00" });
    createTask({ title: "Later", dueDate: "2026-12-18" });
    createClass({ title: "Databases", moduleCode: "CMPU2007", room: "B204", weekday: "wednesday", start: "14:00", end: "15:00", validFrom: "2026-09-14" });

    expect(whatsLeft()).toEqual({
      today: TODAY,
      habits: ["Water", "Run"],
      tasks: ["Buy milk", "Hand in essay"],
      text: "2 habits left: Water (0 of 8 glasses) and Run (0 of 3 this week). 2 tasks: Buy milk (overdue) and Hand in essay at 17:00. Next class: CMPU2007 Databases at 14:00 in B204.",
    });
    at("2026-12-16T14:30:00Z");
    expect(whatsLeft().text).toContain("Now: CMPU2007 Databases until 15:00 in B204.");
    at("2026-12-16T15:30:00Z");
    expect(whatsLeft().text).not.toContain("Databases");
  });

  it("says when everything is done", () => {
    habits.setHabitLog(habits.createHabit({ name: "Read" }).id, TODAY, 1);
    expect(whatsLeft().text).toBe("All habits done. No tasks left.");
  });
});

describe("over REST", () => {
  const text = { accept: "text/plain" };

  it("sends a sentence instead of JSON when asked for text/plain, errors included", async () => {
    const token = newToken("write");
    habits.createHabit({ name: "Read" });

    const logged = await rest("POST", "/habits/by-name/log", { token, body: { name: "read" }, headers: text });
    expect(logged.status).toBe(200);
    expect(logged.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(logged.body).toBe("Read done.");

    const json = await rest("POST", "/habits/by-name/log", { token, body: { name: "read" } });
    expect(json.body).toMatchObject({ habit: { name: "Read", doneToday: true }, date: TODAY, value: 1, text: "Read was already done." });

    expect(await rest("POST", "/habits/by-name/log", { token, body: { name: "guitar" }, headers: text })).toMatchObject({ status: 404, body: "No habit called “guitar”." });
    expect(await rest("GET", "/today/left", { token: "nope", headers: text })).toMatchObject({ status: 401, body: "Missing or invalid token." });
    expect((await rest("GET", "/today/left", { token, headers: text })).body).toBe("All habits done. No tasks left.");
    // Operations without a sentence still answer in JSON.
    expect((await rest("GET", "/lists", { token, headers: text })).body).toMatchObject({ lists: [{ name: "Inbox" }] });
  });

  it("quick-adds a task and says what it understood", async () => {
    const token = newToken("write");
    const added = await rest("POST", "/tasks/quick", { token, body: { text: "Buy milk tomorrow 3pm" }, headers: text });
    expect(added.body).toBe("Added “Buy milk” for tomorrow at 15:00.");
  });

  it("syncs Health with a write token only and logs it", async () => {
    habits.createHabit({ name: "Walk", healthMetric: "steps", healthThreshold: 8000 });
    expect((await rest("POST", "/health-sync", { token: newToken("read"), body: { steps: 9000 } })).status).toBe(403);
    const token = newToken("write");
    const synced = await rest("POST", "/health-sync", { token, body: { date: TODAY, steps: 9000, sleepMinutes: 380, workouts: 0, mindfulMinutes: 12 } });
    expect(synced).toMatchObject({ status: 200, body: { date: TODAY, ticked: ["Walk"], text: "Ticked Walk." } });
    expect(getDb().select().from(activityLog).all().map((a) => a.summary)).toEqual(["Synced Apple Health for 16 Dec 2026: ticked “Walk”"]);
    expect((await rest("POST", "/health-sync", { token, body: { steps: "9000" } })).status).toBe(400);
    expect((await rest("POST", "/health-sync", { token, body: { steps: 1, heartRate: 60 } })).status).toBe(400);
  });

  it("sets the Health link through the API", async () => {
    const token = newToken("write");
    const created = await rest("POST", "/habits", { token, body: { name: "Meditate", type: "duration", target: 10, healthMetric: "mindfulMinutes", healthThreshold: 10 } });
    expect(created.body.habit).toMatchObject({ healthMetric: "mindfulMinutes", healthThreshold: 10, fromHealthToday: false });
  });

  it("offers the new tools over MCP", async () => {
    const client = await mcpClient(newToken("write"));
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const name of ["whats_left", "log_habit_by_name", "sync_health"]) expect(names).toContain(name);
    const read = (await (await mcpClient(newToken("read"))).listTools()).tools.map((t) => t.name);
    expect(read).toContain("whats_left");
    expect(read).not.toContain("sync_health");
  });
});
