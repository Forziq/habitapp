import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, habitLogs } from "@/db/schema";
import { habitHistory } from "@/server/services/habit-stats";
import * as habits from "@/server/services/habits";
import { setMood } from "@/server/services/mood";
import { getToday } from "@/server/services/today";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Wed 16 Dec 2026, noon. The week runs Mon 14 to Sun 20.
const NOW = "2026-12-16T12:00:00Z";
const TODAY = "2026-12-16";
const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  at(NOW);
});
afterEach(() => vi.useRealTimers());

const fails = (fn: () => unknown, message: string) => expect(fn).toThrow(message);
const todayIds = () => getToday(TODAY).habits.map((h) => h.id);

describe("skipping a day", () => {
  it("keeps the streak, takes the habit off Today and allows one a week", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, "2026-12-14", 1);
    habits.setHabitLog(read.id, "2026-12-15", 1);
    const skipped = habits.skipDay(read.id, TODAY);
    expect(skipped).toMatchObject({ skippedToday: true, dueToday: false, skipsLeft: 0, currentStreak: 2 });
    expect(todayIds()).toEqual([]);
    // Sunday 13 is last week, which has its own skip.
    expect(habits.skipDay(read.id, "2026-12-13").skipsLeft).toBe(0);
    const stretch = habits.createHabit({ name: "Stretch" });
    habits.skipDay(stretch.id, "2026-12-14");
    fails(() => habits.skipDay(stretch.id, TODAY), "You've already skipped a day this week.");

    expect(habits.skipDay(read.id, TODAY, false)).toMatchObject({ skippedToday: false, dueToday: true, skipsLeft: 1 });
    habits.skipDay(read.id, TODAY);
    expect(habits.setHabitLog(read.id, TODAY, 1)).toMatchObject({ skippedToday: false, doneToday: true, currentStreak: 3 });
  });

  it("refuses a day that's done, a future day and quit habits", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, TODAY, 1);
    fails(() => habits.skipDay(read.id, TODAY), "That day is already done.");
    fails(() => habits.skipDay(read.id, "2026-12-17"), "You can't log that day.");
    const smoke = habits.createHabit({ name: "Smoking", type: "quit" });
    fails(() => habits.skipDay(smoke.id, TODAY), "no days to skip");
  });
});

describe("pausing", () => {
  it("hides the habit until the day after, and keeps the paused days when it ends early", () => {
    at("2026-12-14T12:00:00Z");
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, "2026-12-13", 1);
    expect(habits.pauseHabit(read.id, "2026-12-20")).toMatchObject({ pausedUntil: "2026-12-20", dueToday: false });

    at(NOW);
    expect(habits.getHabit(read.id)).toMatchObject({ pausedUntil: "2026-12-20", currentStreak: 1 });
    expect(todayIds()).toEqual([]);
    expect(habits.pauseHabit(read.id, null)).toMatchObject({ pausedUntil: null, dueToday: true, currentStreak: 1 });
    const days = habitHistory(read.id, TODAY, "monday").days.slice(-4);
    expect(days.map((d) => d.state)).toEqual(["done", "paused", "paused", "missed"]);
  });

  it("can still be ticked off, and the streak goes up", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, "2026-12-14", 1);
    habits.setHabitLog(read.id, "2026-12-15", 1);
    habits.pauseHabit(read.id, "2026-12-20");
    expect(habits.setHabitLog(read.id, TODAY, 1)).toMatchObject({ pausedUntil: "2026-12-20", doneToday: true, onToday: true, currentStreak: 3, bestStreak: 3 });
    // A day of the pause that wasn't done breaks nothing.
    at("2026-12-18T12:00:00Z");
    expect(habits.getHabit(read.id)).toMatchObject({ doneToday: false, dueToday: false, onToday: false, currentStreak: 3 });
    expect(habits.setHabitLog(read.id, "2026-12-18", 1).currentStreak).toBe(4);
    expect(habitHistory(read.id, "2026-12-18", "monday").days.slice(-3).map((d) => d.state)).toEqual(["done", "paused", "done"]);
  });

  it("refuses a day in the past or more than a year away", () => {
    const read = habits.createHabit({ name: "Read" });
    fails(() => habits.pauseHabit(read.id, "2026-12-15"), "Pick today or a later day.");
    fails(() => habits.pauseHabit(read.id, "2027-12-17"), "a year at most");
    expect(habits.pauseHabit(read.id, TODAY).pausedUntil).toBe(TODAY);
  });
});

describe("x times a week", () => {
  it("is on Today every day, a must when the days left equal the ticks needed, and a bonus once met", () => {
    const run = habits.createHabit({ name: "Run", schedule: "weekly", perWeek: 2 });
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(run.id, "2026-12-14", 1);
    expect(habits.getHabit(run.id)).toMatchObject({
      weekProgress: { done: 1, target: 2, needed: 1, daysLeft: 5, state: "open" },
      dueToday: false,
      onToday: true,
      streakUnit: "week",
      currentStreak: 0,
    });
    at("2026-12-20T12:00:00Z");
    expect(habits.getHabit(run.id)).toMatchObject({ weekProgress: { needed: 1, daysLeft: 1, state: "must" }, dueToday: true });
    at(NOW);
    habits.setHabitLog(run.id, "2026-12-15", 1);
    expect(habits.getHabit(run.id)).toMatchObject({ weekProgress: { done: 2, target: 2, needed: 0, state: "met" }, dueToday: false, onToday: true, currentStreak: 1 });
    // Still listed, below the habits that are due.
    expect(todayIds()).toEqual([read.id, run.id]);
    habits.setHabitLog(run.id, TODAY, 1);
    expect(habits.getHabit(run.id)).toMatchObject({ weekProgress: { done: 3, state: "met" }, currentStreak: 1 });
    fails(() => habits.updateHabit(run.id, { perWeek: 7 }), "");
  });
});

describe("timer", () => {
  it("adds the minutes to the day it started on", () => {
    const read = habits.createHabit({ name: "Read", type: "duration", target: 30 });
    expect(read.unit).toBeNull();
    habits.startTimer(read.id);
    fails(() => habits.startTimer(read.id), "already running");
    expect(habits.getHabit(read.id).timerStartedAt).toBe(NOW.replace("Z", ".000Z"));
    at("2026-12-16T12:25:20Z");
    expect(habits.stopTimer(read.id)).toMatchObject({ minutes: 25, date: TODAY, habit: { todayValue: 25, doneToday: false, timerStartedAt: null } });
    fails(() => habits.stopTimer(read.id), "isn't running");

    // Started before the day ends at 04:00, stopped after.
    at("2026-12-17T03:50:00Z");
    habits.startTimer(read.id);
    at("2026-12-17T04:20:00Z");
    expect(habits.stopTimer(read.id)).toMatchObject({ minutes: 30, date: TODAY });
    expect(habitHistory(read.id, "2026-12-17", "monday").days.at(-2)).toMatchObject({ value: 55, state: "done" });
  });

  it("can throw the time away and is only for timed habits", () => {
    const read = habits.createHabit({ name: "Read", type: "duration", target: 30 });
    habits.startTimer(read.id);
    at("2026-12-16T13:00:00Z");
    expect(habits.stopTimer(read.id, false)).toMatchObject({ minutes: 0, habit: { todayValue: 0 } });
    const tick = habits.createHabit({ name: "Stretch" });
    fails(() => habits.startTimer(tick.id), "Only timed habits");
    habits.startTimer(read.id);
    expect(habits.updateHabit(read.id, { type: "count" }).timerStartedAt).toBeNull();
  });
});

describe("quit habits", () => {
  it("count days since the last slip and are never on Today", () => {
    at("2026-12-13T12:00:00Z");
    const smoke = habits.createHabit({ name: "Smoking", type: "quit", reminderTime: "09:00", target: 5 });
    expect(smoke).toMatchObject({ target: 1, reminderTime: null, currentStreak: 0, dueToday: false });
    at(NOW);
    expect(habits.getHabit(smoke.id).currentStreak).toBe(3);
    const { habit, slip } = habits.logSlip(smoke.id, { note: " after dinner " });
    expect(slip).toMatchObject({ date: TODAY, note: "after dinner" });
    expect(habit).toMatchObject({ currentStreak: 0, bestStreak: 3, slips: 1, lastSlipDate: slip.date });
    expect(todayIds()).toEqual([]);
    fails(() => habits.setHabitLog(smoke.id, TODAY, 1), "log a slip instead");
    fails(() => habits.logSlip(smoke.id, { at: "2026-12-17T12:00:00Z" }), "hasn't come yet");

    const history = habitHistory(smoke.id, TODAY, "monday");
    expect(history.slips).toHaveLength(1);
    expect(history.slipWeeks.at(-1)).toEqual({ from: "2026-12-14", slips: 1 });
    expect(history.last30).toMatchObject({ due: 0, percent: null });
  });

  it("counts a slip at 01:00 for the day before", () => {
    const smoke = habits.createHabit({ name: "Smoking", type: "quit" });
    expect(habits.logSlip(smoke.id, { at: "2026-12-16T01:00:00Z" }).slip.date).toBe("2026-12-15");
    fails(() => habits.logSlip(habits.createHabit({ name: "Read" }).id, {}), "Only quit habits");
  });
});

describe("notes", () => {
  it("keeps one line a day, shown in the history, and goes when emptied", () => {
    const read = habits.createHabit({ name: "Read" });
    expect(habits.setCheckinNote(read.id, TODAY, "Big gym day\n  then reading").noteToday).toBe("Big gym day then reading");
    expect(habits.getHabit(read.id)).toMatchObject({ doneToday: false, todayValue: 0 });
    habits.setHabitLog(read.id, TODAY, 1);
    habits.setHabitLog(read.id, TODAY, 0);
    expect(habits.getHabit(read.id).noteToday).toBe("Big gym day then reading");
    expect(habitHistory(read.id, TODAY, "monday").days.at(-1)).toMatchObject({ note: "Big gym day then reading", state: "missed" });
    habits.setCheckinNote(read.id, TODAY, "  ");
    expect(getDb().select().from(habitLogs).all()).toEqual([]);
    fails(() => habits.setCheckinNote(read.id, TODAY, "x".repeat(141)), "140 characters");
  });
});

describe("mood", () => {
  it("is set, shown on Today and cleared", () => {
    expect(setMood(TODAY, 4)).toEqual({ date: TODAY, value: 4 });
    expect(getToday(TODAY).mood).toBe(4);
    setMood(TODAY, null);
    expect(getToday(TODAY).mood).toBeNull();
    fails(() => setMood(TODAY, 6), "1 to 5");
    fails(() => setMood("2026-12-17", 3), "You can't log that day.");
  });
});

describe("API and MCP", () => {
  it("skip, pause, note, timer, slip and mood go through REST and are logged", async () => {
    const token = newToken("write");
    const read = habits.createHabit({ name: "Read", type: "duration", target: 20 });
    const smoke = habits.createHabit({ name: "Smoking", type: "quit" });

    const skip = await rest("PUT", `/habits/${read.id}/skips/${TODAY}`, { token, body: {} });
    expect(skip.status).toBe(200);
    expect(skip.body).toMatchObject({ date: TODAY, skipped: true, habit: { skippedToday: true } });
    expect((await rest("PUT", `/habits/${read.id}/skips/${TODAY}`, { token, body: { skipped: false } })).body.habit.skippedToday).toBe(false);
    expect((await rest("POST", `/habits/${read.id}/pause`, { token, body: { until: "2026-12-18" } })).body.habit.pausedUntil).toBe("2026-12-18");
    expect((await rest("PUT", `/habits/${read.id}/notes/${TODAY}`, { token, body: { note: "Tired" } })).body.habit.noteToday).toBe("Tired");
    expect((await rest("POST", `/habits/${read.id}/timer/start`, { token, body: {} })).status).toBe(200);
    at("2026-12-16T12:10:00Z");
    expect((await rest("POST", `/habits/${read.id}/timer/stop`, { token, body: {} })).body).toMatchObject({ minutes: 10 });
    expect((await rest("POST", `/habits/${smoke.id}/slips`, { token, body: { note: "One" } })).body.slip.note).toBe("One");
    expect((await rest("PUT", `/moods/${TODAY}`, { token, body: { value: 3 } })).body).toEqual({ date: TODAY, value: 3 });
    expect((await rest("PUT", `/habits/${smoke.id}/skips/${TODAY}`, { token, body: {} })).status).toBe(400);

    const actions = getDb().select().from(activityLog).all().map((a) => a.action);
    expect(actions).toEqual(["skip", "unskip", "pause", "note", "timer", "timer", "slip", "mood"]);
    expect((await rest("PUT", `/moods/${TODAY}`, { token: newToken("read"), body: { value: 3 } })).status).toBe(403);
  });

  it("offers the new tools over MCP", async () => {
    const client = await mcpClient(newToken("write"));
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of ["skip_day", "pause_habit", "log_slip", "start_timer", "stop_timer", "set_checkin_note", "log_mood"]) expect(names).toContain(name);
    const read = habits.createHabit({ name: "Read" });
    const result = await client.callTool({ name: "skip_day", arguments: { id: read.id } });
    expect(result.isError).toBeFalsy();
    expect(habits.getHabit(read.id).skippedToday).toBe(true);
  });
});

describe("skipping a day part done", () => {
  it("keeps the amount, which comes back when the skip is taken back", () => {
    const water = habits.createHabit({ name: "Water", type: "count", target: 8 });
    habits.setHabitLog(water.id, TODAY, 5);
    expect(habits.skipDay(water.id, TODAY)).toMatchObject({ skippedToday: true, todayValue: 0 });
    expect(habits.skipDay(water.id, TODAY, false)).toMatchObject({ skippedToday: false, todayValue: 5 });
  });
});
