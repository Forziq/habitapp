import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, aiJobs, energyLog, focusSessions, settings, stuckLogs, tasks, users } from "@/db/schema";
import { completeJob } from "@/server/services/ai-queue";
import { currentEnergy, setEnergyLevel } from "@/server/services/energy";
import { focusState, logStuck, startFocus, stopFocus } from "@/server/services/focus";
import { setClaudeAccess } from "@/server/services/settings";
import { completeTask, createTask, DELETED_TASK_TTL_MS, deleteTask, updateTask, upcomingAssignments } from "@/server/services/tasks";
import { getToday } from "@/server/services/today";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Wed 16 Dec 2026, noon in Dublin (GMT).
const NOW = "2026-12-16T12:00:00Z";
const TODAY = "2026-12-16";
const at = (iso: string) => vi.setSystemTime(new Date(iso));
let ownerId: number;

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  at(NOW);
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => vi.useRealTimers());

const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;
const openJobs = () =>
  getDb()
    .select()
    .from(aiJobs)
    .all()
    .filter((job) => job.status === "queued" || job.status === "claimed")
    .map((job) => [job.type, job.targetId]);

describe("energy on tasks", () => {
  it("queues a task saved without energy for Claude, and not one with it", () => {
    const plain = createTask({ title: "Email tutor" });
    createTask({ title: "Gym", energy: "high" });
    expect(openJobs()).toEqual([["tag_energy", plain.id]]);
  });

  it("lets Claude set the level, and drops the job when the task is completed first", () => {
    const tagged = createTask({ title: "Read chapter" });
    const done = createTask({ title: "Bins" });
    const job = getDb().select().from(aiJobs).all()[0];
    expect(completeJob({ id: job.id, energy: "low" }).task?.energy).toBe("low");
    completeTask(done.id);
    expect(openJobs()).toEqual([]);
    expect(getDb().select().from(aiJobs).all().map((j) => [j.targetId, j.status])).toEqual([
      [tagged.id, "done"],
      [done.id, "dismissed"],
    ]);
  });

  it("closes the job when Egor sets the level, and queues again when he clears it", () => {
    const task = createTask({ title: "Essay" });
    expect(updateTask(task.id, { energy: "okay" }).energy).toBe("okay");
    expect(openJobs()).toEqual([]);
    updateTask(task.id, { title: "Essay draft" });
    expect(openJobs()).toEqual([]);
    updateTask(task.id, { energy: null });
    expect(openJobs()).toEqual([["tag_energy", task.id]]);
  });

  it("gives the next of a repeating task the same energy", () => {
    const task = createTask({ title: "Hoover", energy: "low", dueDate: TODAY, recurrence: { type: "daily" } });
    expect(completeTask(task.id).next?.energy).toBe("low");
    expect(openJobs()).toEqual([]);
  });
});

describe("the energy selector", () => {
  it("records each change silently and keeps it for the app day", () => {
    expect(currentEnergy()).toEqual({ level: null, at: null });
    setEnergyLevel("low");
    at("2026-12-16T15:00:00Z");
    setEnergyLevel("low");
    setEnergyLevel("high");
    expect(currentEnergy().level).toBe("high");
    expect(getDb().select().from(energyLog).all().map((row) => row.level)).toEqual(["low", "high"]);
    // 03:59 is still the same app day; 04:00 starts a new one.
    at("2026-12-17T03:59:00Z");
    expect(currentEnergy().level).toBe("high");
    at("2026-12-17T04:00:00Z");
    expect(currentEnergy().level).toBe(null);
  });

  it("puts matching tasks first on Today, untagged ones counting as okay", () => {
    const hard = createTask({ title: "Hard", dueDate: TODAY, energy: "high" });
    const plain = createTask({ title: "Plain", dueDate: TODAY });
    const easy = createTask({ title: "Easy", dueDate: TODAY, energy: "low" });
    const order = () => getToday(TODAY).dueToday.map((t) => t.id);
    expect(order()).toEqual([hard.id, plain.id, easy.id]);
    setEnergyLevel("low");
    expect(order()).toEqual([easy.id, hard.id, plain.id]);
    setEnergyLevel("okay");
    expect(order()).toEqual([plain.id, hard.id, easy.id]);
  });
});

describe("focus", () => {
  it("runs 5 minutes by default and ends by itself, even with the app closed", () => {
    const task = createTask({ title: "Essay", energy: "high" });
    expect(startFocus({ taskId: task.id }).running).toMatchObject({ taskId: task.id, taskTitle: "Essay", preset: 5, endsAt: "2026-12-16T12:05:00.000Z" });
    expect(() => startFocus({})).toThrow("already running");
    at("2026-12-16T12:09:00Z");
    expect(focusState()).toEqual({ running: null, minutesToday: 5 });
    expect(getDb().select().from(focusSessions).get()?.endedAt?.toISOString()).toBe("2026-12-16T12:05:00.000Z");
  });

  it("counts whole minutes when stopped early, or none when not saved", () => {
    startFocus({ preset: 25 });
    at("2026-12-16T12:12:40Z");
    expect(stopFocus().session.minutes).toBe(12);
    startFocus({ preset: 50 });
    at("2026-12-16T12:30:00Z");
    expect(stopFocus(false).state.minutesToday).toBe(12);
    expect(() => stopFocus()).toThrow("No focus session");
    expect(() => startFocus({ preset: 20 })).toThrow("Pick 5, 15, 25, 50");
  });

  it("counts minutes for the app day the session started in", () => {
    // Started at 03:50, still the 16th in the app; it ends at 04:05, on the 17th.
    at("2026-12-17T03:50:00Z");
    startFocus({ preset: 15 });
    at("2026-12-17T04:10:00Z");
    expect(focusState()).toEqual({ running: null, minutesToday: 0 });
    at("2026-12-17T03:59:00Z");
    expect(focusState().minutesToday).toBe(15);
  });
});

describe("I'm stuck", () => {
  it("logs the reason and offers what helps", () => {
    const task = createTask({ title: "Dissertation", energy: "high" });
    expect(logStuck({ taskId: task.id, reason: "unclear" }).offers).toEqual({ split: true, lowEnergy: false });
    expect(logStuck({ taskId: task.id, reason: "overwhelmed" }).offers).toEqual({ split: true, lowEnergy: false });
    expect(logStuck({ taskId: task.id, reason: "tired" }).offers).toEqual({ split: false, lowEnergy: true });
    expect(logStuck({ taskId: task.id, reason: "bored" }).offers).toEqual({ split: false, lowEnergy: false });
    expect(getDb().select().from(stuckLogs).all().map((row) => row.reason)).toEqual(["unclear", "overwhelmed", "tired", "bored"]);
    expect(() => logStuck({ taskId: 999, reason: "bored" })).toThrow("Unknown task");
  });

  it("keeps the logs and sessions when a deleted task is purged", () => {
    const task = createTask({ title: "Old", energy: "low" });
    logStuck({ taskId: task.id, reason: "bored" });
    startFocus({ taskId: task.id });
    stopFocus();
    deleteTask(task.id);
    at(new Date(Date.parse(NOW) + DELETED_TASK_TTL_MS + 60_000).toISOString());
    deleteTask(createTask({ title: "Trigger purge", energy: "low" }).id);
    expect(getDb().select().from(tasks).all().map((row) => row.title)).toEqual(["Trigger purge"]);
    expect(getDb().select().from(stuckLogs).get()?.taskId).toBe(null);
    expect(getDb().select().from(focusSessions).get()?.taskId).toBe(null);
  });
});

describe("assignments", () => {
  it("shows open ones due in the next 14 days with the days left", () => {
    const essay = createTask({ title: "Essay", energy: "high", dueDate: "2026-12-18", isAssignment: true, classModule: "CMPU2007" });
    createTask({ title: "Far off", energy: "high", dueDate: "2026-12-31", isAssignment: true });
    createTask({ title: "Not one", energy: "high", dueDate: "2026-12-18" });
    const report = createTask({ title: "Report", energy: "high", dueDate: "2026-12-30", isAssignment: true });
    expect(upcomingAssignments(TODAY).map(({ task, daysLeft }) => [task.title, task.classModule, daysLeft])).toEqual([
      ["Essay", "CMPU2007", 2],
      ["Report", null, 14],
    ]);
    completeTask(report.id);
    expect(getToday(TODAY).assignments.map((a) => a.task.id)).toEqual([essay.id]);
  });

  it("drops the module when it stops being an assignment", () => {
    const task = createTask({ title: "Lab", energy: "okay", isAssignment: true, classModule: "CMPU2007" });
    expect(updateTask(task.id, { isAssignment: false })).toMatchObject({ isAssignment: false, classModule: null });
  });
});

describe("over MCP and REST", () => {
  it("sets energy, focuses and logs being stuck, each write in the activity log", async () => {
    const client = await mcpClient(newToken("write", "Claude"));
    const task = createTask({ title: "Essay", energy: "high" });
    const energy = JSON.parse(text(await client.callTool({ name: "set_energy", arguments: { level: "low" } })));
    expect(energy.level).toBe("low");
    const started = JSON.parse(text(await client.callTool({ name: "start_focus", arguments: { taskId: task.id, preset: 15 } })));
    expect(started.running.preset).toBe(15);
    const stuck = JSON.parse(text(await client.callTool({ name: "log_stuck", arguments: { taskId: task.id, reason: "tired" } })));
    expect(stuck.offers).toEqual({ split: false, lowEnergy: true });
    at("2026-12-16T12:07:00Z");
    await client.callTool({ name: "stop_focus", arguments: {} });
    const today = JSON.parse(text(await client.callTool({ name: "get_today", arguments: {} })));
    expect(today.focus.minutesToday).toBe(7);
    expect(today.energy.level).toBe("low");
    expect(getDb().select().from(activityLog).all().map((entry) => entry.summary)).toEqual([
      "Set energy to low",
      "Started 15 min of focus on “Essay”",
      "Stuck on “Essay”: tired",
      "Stopped focus after 7 min",
    ]);
  });

  it("refuses when Claude's access to Tasks is off, but not over REST", async () => {
    setClaudeAccess(ownerId, "tasks", false);
    const token = newToken("write");
    const client = await mcpClient(token);
    expect((await client.callTool({ name: "get_energy", arguments: {} })).isError).toBe(true);
    expect((await rest("PUT", "/energy", { token, body: { level: "high" } })).body.level).toBe("high");
    expect((await rest("POST", "/focus", { token, body: {} })).body.running.preset).toBe(5);
  });
});
