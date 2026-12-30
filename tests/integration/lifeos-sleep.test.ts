import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, alarmLogs, healthDays, settings, users } from "@/db/schema";
import { bodyInUse, bodyWeek } from "@/server/services/body";
import { createClass } from "@/server/services/classes";
import { syncHealth } from "@/server/services/health";
import { monthReview } from "@/server/services/reviews";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import { answerWeekPrompt, getBedtime, lastNightAlarm, logAlarm, nightsBetween, recentAlarms, setWakeTimes, wakeTimeFor, wakeWeek, weekPrompt } from "@/server/services/sleep";
import { getWrapped } from "@/server/services/wrapped";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

// Mon 21 Dec 2026, 23:15 in Dublin (GMT).
const NOW = "2026-12-21T23:15:00Z";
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

describe("wake-up times", () => {
  it("has none until one is set", () => {
    expect(wakeTimeFor("2026-12-22")).toBeNull();
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    expect(wakeTimeFor("2026-12-22")).toBe("07:00");
    setWakeTimes({ times: [{ date: "2026-12-22", time: null }] });
    expect(wakeTimeFor("2026-12-22")).toBeNull();
  });

  it("gives a Monday-to-Sunday week and the next morning", () => {
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    const week = wakeWeek();
    expect(week.weekStart).toBe("2026-12-21");
    expect(week.days).toHaveLength(7);
    expect(week.days[1]).toEqual({ date: "2026-12-22", time: "07:00" });
    expect(week.days[2]).toEqual({ date: "2026-12-23", time: null });
    expect(week.next).toEqual({ date: "2026-12-22", time: "07:00", firstClass: null });
    expect(wakeWeek("2026-12-30").weekStart).toBe("2026-12-28");
  });

  it("refuses a bad time", () => {
    expect(() => setWakeTimes({ times: [{ date: "2026-12-22", time: "7am" }] })).toThrow("HH:MM");
  });
});

const classAt = (start: string) => createClass({ title: "Databases", weekday: "tuesday", start, end: "13:00", validFrom: "2026-12-01" });

describe("bedtime", () => {
  it("offers two alarms for the next morning, and the first one on its own as before", () => {
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    expect(getBedtime()).toEqual({
      wakeDate: "2026-12-22",
      wakeTime: "07:00",
      firstClass: null,
      choices: [
        { time: "07:00", cycles: 5, length: "7h 30m", words: "07:00 · 7h 30m", afterClass: false },
        { time: "08:30", cycles: 6, length: "9h", words: "08:30 · 9h, 1h 30m after 07:00", afterClass: false },
      ],
      prompt: "Up by 07:00. Which alarm?",
      alarmAt: "2026-12-22T07:00:00.000Z",
      alarmDate: "2026-12-22",
      alarmTime: "07:00",
      cycles: 5,
      sleepMinutes: 450,
      sentence: "Alarm 07:00 · 5 cycles · 7h 30m",
    });
  });

  it("goes by the time to fall asleep", () => {
    updateSettings(ownerId, { sleepFallAsleepMin: 30 });
    expect(getBedtime().choices.map((choice) => choice.time)).toEqual(["07:15", "08:45"]);
  });

  it("knows the morning's first class", () => {
    classAt("08:00");
    expect(getBedtime()).toMatchObject({ wakeTime: null, firstClass: "08:00", prompt: "First class 08:00. Which alarm?" });
    expect(getBedtime().choices.map((choice) => choice.afterClass)).toEqual([false, true]);
  });

  it("has no alarm at midday, and says so", () => {
    at("2026-12-21T12:00:00Z");
    setWakeTimes({ times: [{ date: "2026-12-22", time: "09:00" }] });
    const bed = getBedtime();
    expect(bed).toMatchObject({ choices: [], alarmTime: null, cycles: null, sentence: "Too early to set an alarm. Be in bed by 01:15 for 7h 30m before 09:00." });
    expect(() => logAlarm()).toThrow("Too early to set an alarm.");
  });
});

describe("the alarm log", () => {
  it("logs the bedtime alarm and finds it the next morning", () => {
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    const alarm = logAlarm();
    expect(alarm).toMatchObject({ alarmAt: "2026-12-22T07:00:00.000Z", alarmDate: "2026-12-22", alarmTime: "07:00", cycles: 5 });
    at("2026-12-22T08:00:00Z");
    expect(lastNightAlarm()?.id).toBe(alarm.id);
    at("2026-12-22T18:00:00Z");
    expect(lastNightAlarm()).toBeNull();
  });

  it("logs a time given by the Shortcut, the next time it comes round", () => {
    expect(logAlarm({ time: "07:04", cycles: 5 })).toMatchObject({ alarmAt: "2026-12-22T07:04:00.000Z", cycles: 5 });
    // Worked out: 23:30 start, 07:30 is 8h on: 5 whole cycles.
    expect(logAlarm({ time: "07:30" }).cycles).toBe(5);
    // Picked at 23:15, set and logged a few minutes later: still five.
    at("2026-12-21T23:19:00Z");
    expect(logAlarm({ time: "07:00" }).cycles).toBe(5);
  });

  it("keeps one a night: a later one replaces it, also after midnight", () => {
    logAlarm({ time: "07:00" });
    at("2026-12-22T04:10:00Z");
    logAlarm({ time: "08:30" });
    expect(recentAlarms().map((alarm) => alarm.alarmTime)).toEqual(["08:30"]);
    // The next evening is another night, even in the same day of the app.
    at("2026-12-22T22:30:00Z");
    logAlarm({ time: "06:15" });
    expect(recentAlarms().map((alarm) => alarm.alarmTime)).toEqual(["06:15", "08:30"]);
  });

  it("keeps the last seven, newest first", () => {
    for (let i = 0; i < 9; i++) {
      at(`2026-12-${String(10 + i).padStart(2, "0")}T23:00:00Z`);
      logAlarm({ time: "07:00" });
    }
    const recent = recentAlarms();
    expect(recent).toHaveLength(7);
    expect(recent[0].setAt).toBe("2026-12-18T23:00:00.000Z");
  });
});

describe("sleep as an estimate", () => {
  const night = (set: string, time: string) => {
    at(set);
    logAlarm({ time });
  };

  it("goes from the alarm once it has gone off, and Apple Health wins", () => {
    night("2026-12-21T01:25:00Z", "09:10");
    night("2026-12-21T23:16:00Z", "07:00");
    at("2026-12-22T06:59:00Z");
    expect(nightsBetween("2026-12-21", "2026-12-27")).toEqual([{ date: "2026-12-21", minutes: 450, estimate: true }]);
    at("2026-12-22T07:00:00Z");
    expect(nightsBetween("2026-12-21", "2026-12-27")).toHaveLength(2);
    syncHealth({ date: "2026-12-21", sleepMinutes: 401 });
    expect(nightsBetween("2026-12-21", "2026-12-27")).toEqual([
      { date: "2026-12-21", minutes: 401, estimate: false },
      { date: "2026-12-22", minutes: 450, estimate: true },
    ]);
  });

  it("is marked in Body, Today, the monthly review, Wrapped and Claude's tools, and never written to Health's days", async () => {
    night("2026-12-21T01:25:00Z", "09:10");
    at("2026-12-21T10:00:00Z");
    expect(bodyInUse()).toBe(true);
    expect(bodyWeek().days[0]).toMatchObject({ date: "2026-12-21", sleepMinutes: 450, sleepEstimated: true });
    expect(bodyWeek().summary).toMatchObject({ sleep: 450, estimated: 1, nights: 1 });
    expect(monthReview("2026-12").sleep).toMatchObject({ average: 450, good: 1, estimated: 1 });
    expect(getWrapped("2026-12").sleep).toMatchObject({ nights: 1, estimated: 1 });
    const token = newToken("read");
    expect((await rest("GET", "/body/week", { token })).body.days[0]).toMatchObject({ sleepMinutes: 450, sleepEstimated: true });
    expect(getDb().select().from(healthDays).all()).toEqual([]);
  });
});

describe("the Monday prompt", () => {
  it("asks once a week, prefilled from last week, until answered", () => {
    setWakeTimes({ times: [{ date: "2026-12-15", time: "07:30" }, { date: "2026-12-16", time: "08:00" }] });
    at("2026-12-21T10:00:00Z");
    const prompt = weekPrompt();
    expect(prompt?.weekStart).toBe("2026-12-21");
    expect(prompt?.days.slice(0, 3)).toEqual([
      { date: "2026-12-21", time: null },
      { date: "2026-12-22", time: "07:30" },
      { date: "2026-12-23", time: "08:00" },
    ]);
    answerWeekPrompt([{ date: "2026-12-22", time: "07:30" }]);
    expect(weekPrompt()).toBeNull();
    expect(wakeTimeFor("2026-12-22")).toBe("07:30");
    // Next week it asks again.
    at("2026-12-28T10:00:00Z");
    expect(weekPrompt()?.weekStart).toBe("2026-12-28");
  });

  it("asks from today on when the week's first open is later, and stops when put off", () => {
    at("2026-12-24T10:00:00Z");
    expect(weekPrompt()?.days.map((d) => d.date)).toEqual(["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    answerWeekPrompt(null);
    expect(weekPrompt()).toBeNull();
  });

  it("doesn't ask when every day left has its own time", () => {
    at("2026-12-26T10:00:00Z");
    setWakeTimes({ times: [{ date: "2026-12-26", time: "10:00" }, { date: "2026-12-27", time: "10:00" }] });
    expect(weekPrompt()).toBeNull();
  });
});

describe("REST", () => {
  it("sends the sentence as text for Shortcuts and JSON otherwise", async () => {
    const token = newToken("read");
    const plain = await rest("GET", "/sleep/bedtime", { token, headers: { accept: "text/plain" } });
    expect(plain.status).toBe(200);
    expect(plain.body).toBe("Alarm 07:00 · 5 cycles · 7h 30m");
    const json = await rest("GET", "/sleep/bedtime", { token });
    expect(json.body).toMatchObject({ wakeDate: "2026-12-22", wakeTime: null, alarmTime: "07:00" });
    expect(json.body.choices).toHaveLength(2);
  });

  it("sets the next morning's time and logs the alarm that was picked", async () => {
    const token = newToken("write");
    // Without a date it's for the next morning.
    const posted = await rest("POST", "/sleep/wake-time", { token, body: { time: "08:00" } });
    expect(posted.body.day).toEqual({ date: "2026-12-22", time: "08:00" });
    const bed = await rest("GET", "/sleep/bedtime", { token });
    expect(bed.body.choices.map((choice: { words: string }) => choice.words)).toEqual(["07:00 · 7h 30m", "08:30 · 9h, 30 min after 08:00"]);
    const logged = await rest("POST", "/sleep/alarm-set", { token, body: { time: bed.body.choices[1].time } });
    expect(logged.body.alarm).toMatchObject({ alarmTime: "08:30", cycles: 6 });
    expect(getDb().select().from(alarmLogs).all()).toHaveLength(1);
    expect(getDb().select().from(activityLog).all().map((a) => a.summary)).toEqual([
      "Set the wake-up time for 2026-12-22 to 08:00",
      "Alarm set for 08:30 (6 cycles)",
    ]);
  });

  it("logs the alarm with an empty body", async () => {
    const token = newToken("write");
    const logged = await rest("POST", "/sleep/alarm-set", { token });
    expect(logged.body.alarm).toMatchObject({ alarmTime: "07:00", cycles: 5 });
  });
});

describe("MCP", () => {
  it("gets and sets wake-up times and the bedtime", async () => {
    const client = await mcpClient(newToken("write"));
    await client.callTool({ name: "set_wake_times", arguments: { times: [{ date: "2026-12-22", time: "07:00" }, { date: "2026-12-23", time: "08:00" }] } });
    const week = JSON.parse(text(await client.callTool({ name: "get_wake_times", arguments: {} })));
    expect(week.days.slice(1, 3).map((d: { time: string }) => d.time)).toEqual(["07:00", "08:00"]);
    const bed = JSON.parse(text(await client.callTool({ name: "get_bedtime", arguments: {} })));
    expect(bed.choices.map((choice: { time: string }) => choice.time)).toEqual(["07:00", "08:30"]);
  });

  it("is refused when Claude's access to Sleep is off", async () => {
    setClaudeAccess(ownerId, "sleep", false);
    const client = await mcpClient(newToken("write"));
    const result = await client.callTool({ name: "get_bedtime", arguments: {} });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Sleep is switched off");
  });
});
