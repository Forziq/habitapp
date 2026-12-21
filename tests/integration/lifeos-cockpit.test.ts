import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, healthDays, settings, topTasks, users } from "@/db/schema";
import { getCockpit } from "@/server/services/cockpit";
import { focusState, pauseFocus, resumeFocus, startFocus, stopFocus } from "@/server/services/focus";
import { healthOn, syncHealth } from "@/server/services/health";
import { finishWindDown, journalOn, listJournal, saveJournal } from "@/server/services/journal";
import { setClaudeAccess, settingsFor } from "@/server/services/settings";
import { completeTask, createTask, deleteTask } from "@/server/services/tasks";
import { pickedNowTask, setNowTask, setTopThree, topCandidates, topThree } from "@/server/services/top-tasks";
import { startSession } from "@/server/services/trading";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Wed 16 Dec 2026, noon in Dublin (GMT).
const TODAY = "2026-12-16";
const TOMORROW = "2026-12-17";
const at = (iso: string) => vi.setSystemTime(new Date(iso));
let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-16T12:00:00Z");
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => vi.useRealTimers());

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;
const add = (title: string, dueDate: string | null = null) => createTask({ title, energy: "okay", dueDate }).id;
const titles = (date?: string) => topThree(date).tasks.map((t) => t.title);

describe("the Top 3", () => {
  it("shows the first three due while nothing is chosen, and a ticked one keeps its place", () => {
    const first = add("Overdue", "2026-12-14");
    add("A", TODAY);
    add("B", TODAY);
    add("C", TODAY);
    add("Later", TOMORROW);
    expect(topThree()).toMatchObject({ date: TODAY, chosen: false });
    expect(titles()).toEqual(["Overdue", "A", "B"]);
    completeTask(first);
    expect(titles()).toEqual(["Overdue", "A", "B"]);
    expect(topThree().tasks[0]).toMatchObject({ completed: true, doneAt: "12:00" });
    // Yesterday's tick is gone the next day.
    at("2026-12-17T09:00:00Z");
    expect(titles()).toEqual(["A", "B", "C"]);
  });

  it("keeps what was chosen for a day, in order, and never more than three", () => {
    const [a, b, c, d] = ["A", "B", "C", "D"].map((title) => add(title));
    setTopThree({ date: TOMORROW, taskIds: [c, a, b] });
    expect(titles(TOMORROW)).toEqual(["C", "A", "B"]);
    expect(titles()).toEqual([]);
    at("2026-12-17T08:00:00Z");
    expect(topThree()).toMatchObject({ chosen: true });
    expect(titles()).toEqual(["C", "A", "B"]);
    expect(() => setTopThree({ taskIds: [a, b, c, d] })).toThrow("at most 3");
    expect(() => setTopThree({ taskIds: [a, a] })).toThrow("only be picked once");
    expect(() => setTopThree({ date: TODAY, taskIds: [a] })).toThrow("That day is over");
  });

  it("takes only open tasks, but a ticked one already in it may stay", () => {
    const [a, b, c] = ["A", "B", "C"].map((title) => add(title));
    setTopThree({ taskIds: [a, b] });
    completeTask(a);
    completeTask(c);
    expect(setTopThree({ taskIds: [b, a] }).tasks.map((t) => t.id)).toEqual([b, a]);
    expect(() => setTopThree({ taskIds: [c] })).toThrow("it's done");
    deleteTask(b);
    expect(titles()).toEqual(["A"]);
    setTopThree({ taskIds: [] });
    expect(getDb().select().from(topTasks).all()).toEqual([]);
  });

  it("offers what's left of today first when picking for tomorrow", () => {
    add("Due soon", TOMORROW);
    const left = add("Left over");
    const done = add("Done");
    setTopThree({ taskIds: [done, left] });
    completeTask(done);
    expect(topCandidates().map((t) => t.title)).toEqual(["Left over", "Due soon"]);
  });

  it("holds the picked Now task for the day, while it's open", () => {
    const task = add("Essay");
    expect(setNowTask(task)?.id).toBe(task);
    at("2026-12-17T09:00:00Z");
    expect(pickedNowTask()).toBe(null);
    setNowTask(task);
    completeTask(task);
    expect(pickedNowTask()).toBe(null);
    expect(() => setNowTask(task)).toThrow("it's done");
  });
});

describe("pausing focus", () => {
  it("doesn't count the pause, and ends that much later", () => {
    startFocus({ preset: 5 });
    at("2026-12-16T12:02:00Z");
    expect(pauseFocus().running).toMatchObject({ paused: true, secondsLeft: 180 });
    at("2026-12-16T12:30:00Z");
    expect(focusState().running).toMatchObject({ paused: true, secondsLeft: 180 });
    expect(resumeFocus().running).toMatchObject({ paused: false, secondsLeft: 180, endsAt: "2026-12-16T12:33:00.000Z" });
    at("2026-12-16T12:31:10Z");
    pauseFocus();
    at("2026-12-16T12:40:00Z");
    expect(stopFocus()).toMatchObject({ session: { minutes: 3 }, state: { running: null, minutesToday: 3 } });
    expect(() => pauseFocus()).toThrow("No focus session");
  });

  it("ends a session forgotten on pause where it was paused, on a new day", () => {
    startFocus({ preset: 25 });
    at("2026-12-16T12:10:00Z");
    pauseFocus();
    at("2026-12-17T08:00:00Z");
    expect(focusState()).toEqual({ running: null, minutesToday: 0 });
    at("2026-12-16T23:00:00Z");
    expect(focusState().minutesToday).toBe(10);
  });
});

describe("the journal", () => {
  it("keeps three lines a day, changes only those given and drops an empty day", () => {
    saveJournal({ wentWell: " Finished the essay ", forTomorrow: "Gym first" });
    saveJournal({ wentBadly: "Slept late" });
    expect(journalOn(TODAY)).toEqual({ date: TODAY, wentWell: "Finished the essay", wentBadly: "Slept late", forTomorrow: "Gym first" });
    saveJournal({ date: "2026-12-01", wentWell: "Old" });
    expect(listJournal().map((entry) => entry.date)).toEqual([TODAY]);
    expect(listJournal({ from: "2026-12-01" }).map((entry) => entry.date)).toEqual([TODAY, "2026-12-01"]);
    saveJournal({ date: "2026-12-01", wentWell: "" });
    expect(listJournal({ from: "2026-12-01" })).toHaveLength(1);
    expect(() => saveJournal({ date: TOMORROW, wentWell: "x" })).toThrow("hasn't come yet");
    expect(() => saveJournal({ wentWell: "x".repeat(281) })).toThrow("under 280");
  });

  it("remembers that today's wind-down is finished", () => {
    finishWindDown();
    expect(getDb().select().from(settings).get()?.windDownDoneOn).toBe(TODAY);
  });
});

describe("New York's opening time", () => {
  const open = (date: string) => getCockpit(date, [], settingsFor(ownerId)).day.tradingOpen;

  it("is an hour earlier while only one side has changed its clocks, and the setting stays", () => {
    startSession({ mood: 4 });
    expect(open(TODAY)).toBe("14:30");
    expect(open("2027-03-15")).toBe("13:30");
    expect(open("2027-03-29")).toBe("14:30");
    // A Saturday in between: no session.
    expect(open("2027-03-20")).toBeNull();
    expect(settingsFor(ownerId).tradingOpenTime).toBe("14:30");
  });
});

describe("Health figures", () => {
  it("are kept per day, also when they come in several requests", () => {
    syncHealth({ steps: 4100 });
    syncHealth({ sleepMinutes: 432.4 });
    syncHealth({ steps: 8412 });
    expect(healthOn(TODAY)).toMatchObject({ steps: 8412, sleepMinutes: 432, workouts: null });
    expect(getDb().select().from(healthDays).all()).toHaveLength(1);
    expect(healthOn(TOMORROW)).toBe(null);
  });
});

describe("the API", () => {
  it("reads and sets the Top 3, the Now card, focus and the journal over REST", async () => {
    const token = newToken("write");
    const task = add("Essay");
    const set = await rest("PUT", "/top3", { token, body: { date: TOMORROW, taskIds: [task] } });
    expect(set.body).toMatchObject({ date: TOMORROW, chosen: true, tasks: [{ id: task, doneAt: null }] });
    expect((await rest("GET", `/top3?date=${TOMORROW}`, { token })).body.tasks).toHaveLength(1);
    expect((await rest("PUT", "/now", { token, body: { taskId: task } })).body.task.title).toBe("Essay");
    await rest("POST", "/focus", { token, body: { preset: 15 } });
    expect((await rest("POST", "/focus/pause", { token })).body.running.paused).toBe(true);
    expect((await rest("POST", "/focus/resume", { token })).body.running.paused).toBe(false);
    await rest("POST", "/journal", { token, body: { wentWell: "A quiet private line" } });
    expect((await rest("GET", "/journal", { token })).body.entries).toEqual([{ date: TODAY, wentWell: "A quiet private line", wentBadly: "", forTomorrow: "" }]);
    // The journal's words never reach the activity log.
    expect(JSON.stringify(getDb().select().from(activityLog).all())).not.toContain("quiet private");
  });

  it("refuses Claude the journal when its switch is off", async () => {
    const client = await mcpClient(newToken("write"));
    const save = () => client.callTool({ name: "add_journal_entry", arguments: { wentWell: "Walked" } });
    expect((await save()).isError).toBeFalsy();
    setClaudeAccess(ownerId, "journal", false);
    const refused = await save();
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain("Journal is switched off");
  });
});
