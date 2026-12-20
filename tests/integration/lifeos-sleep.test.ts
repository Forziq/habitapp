import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, alarmLogs, settings, users } from "@/db/schema";
import { setClaudeAccess, updateSettings } from "@/server/services/settings";
import { answerWeekPrompt, getBedtime, lastNightAlarm, logAlarm, recentAlarms, setWakeTimes, wakeTimeFor, wakeWeek, weekPrompt } from "@/server/services/sleep";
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
  it("uses the 09:00 default until a morning has its own", () => {
    expect(wakeTimeFor("2026-12-22")).toBe("09:00");
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    expect(wakeTimeFor("2026-12-22")).toBe("07:00");
    setWakeTimes({ times: [{ date: "2026-12-22", time: null }] });
    expect(wakeTimeFor("2026-12-22")).toBe("09:00");
  });

  it("gives a Monday-to-Sunday week and the next morning", () => {
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    const week = wakeWeek();
    expect(week.weekStart).toBe("2026-12-21");
    expect(week.days).toHaveLength(7);
    expect(week.days[1]).toEqual({ date: "2026-12-22", time: "07:00", wake: "07:00" });
    expect(week.days[2]).toEqual({ date: "2026-12-23", time: null, wake: "09:00" });
    expect(week.next).toEqual({ date: "2026-12-22", time: "07:00", wake: "07:00" });
    expect(wakeWeek("2026-12-30").weekStart).toBe("2026-12-28");
  });

  it("refuses a bad time", () => {
    expect(() => setWakeTimes({ times: [{ date: "2026-12-22", time: "7am" }] })).toThrow("HH:MM");
  });
});

describe("bedtime", () => {
  it("works out the alarm for the next morning", () => {
    setWakeTimes({ times: [{ date: "2026-12-22", time: "07:00" }] });
    expect(getBedtime()).toMatchObject({ wakeDate: "2026-12-22", alarmTime: "07:00", cycles: 5, usesDefault: false, sentence: "Alarm 07:00 · 5 cycles · 7h 30m" });
  });

  it("follows the settings", () => {
    updateSettings(ownerId, { sleepFallAsleepMin: 30, sleepAllowanceMin: 0, sleepWakeDefault: "07:15" });
    // 23:45 start; 5 cycles = 07:15.
    expect(getBedtime()).toMatchObject({ alarmTime: "07:15", cycles: 5, usesDefault: true });
  });

  it("is a conflict when the morning has no time and there's no default", () => {
    updateSettings(ownerId, { sleepWakeDefault: null });
    expect(() => getBedtime()).toThrow("No wake-up time for Tuesday 22 December. Set one first.");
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
    expect(plain.body).toBe("Alarm 08:30 · 6 cycles · 9h");
    const json = await rest("GET", "/sleep/bedtime", { token });
    expect(json.body).toMatchObject({ wakeDate: "2026-12-22", wakeTime: "09:00", alarmTime: "08:30", usesDefault: true });
  });

  it("answers 409 with a clear message, then works once the time is posted", async () => {
    updateSettings(ownerId, { sleepWakeDefault: null });
    const token = newToken("write");
    const missing = await rest("GET", "/sleep/bedtime", { token });
    expect(missing.status).toBe(409);
    expect(missing.body.error.message).toBe("No wake-up time for Tuesday 22 December. Set one first.");
    const asText = await rest("GET", "/sleep/bedtime", { token, headers: { accept: "text/plain" } });
    expect(asText).toMatchObject({ status: 409, body: "No wake-up time for Tuesday 22 December. Set one first." });

    // Without a date it's for the next morning, the one the bedtime asked about.
    const posted = await rest("POST", "/sleep/wake-time", { token, body: { time: "07:00" } });
    expect(posted.body.day).toEqual({ date: "2026-12-22", time: "07:00", wake: "07:00" });
    const bed = await rest("GET", "/sleep/bedtime", { token });
    expect(bed.body.alarmTime).toBe("07:00");
    const logged = await rest("POST", "/sleep/alarm-set", { token, body: { time: bed.body.alarmTime, cycles: bed.body.cycles } });
    expect(logged.body.alarm).toMatchObject({ alarmTime: "07:00", cycles: 5 });
    expect(getDb().select().from(alarmLogs).all()).toHaveLength(1);
    expect(getDb().select().from(activityLog).all().map((a) => a.summary)).toEqual([
      "Set the wake-up time for 2026-12-22 to 07:00",
      "Alarm set for 07:00 (5 cycles)",
    ]);
  });

  it("logs the alarm with an empty body", async () => {
    const token = newToken("write");
    const logged = await rest("POST", "/sleep/alarm-set", { token });
    expect(logged.body.alarm).toMatchObject({ alarmTime: "08:30", cycles: 6 });
  });
});

describe("MCP", () => {
  it("gets and sets wake-up times and the bedtime", async () => {
    const client = await mcpClient(newToken("write"));
    await client.callTool({ name: "set_wake_times", arguments: { times: [{ date: "2026-12-22", time: "07:00" }, { date: "2026-12-23", time: "08:00" }] } });
    const week = JSON.parse(text(await client.callTool({ name: "get_wake_times", arguments: {} })));
    expect(week.days.slice(1, 3).map((d: { wake: string }) => d.wake)).toEqual(["07:00", "08:00"]);
    const bed = JSON.parse(text(await client.callTool({ name: "get_bedtime", arguments: {} })));
    expect(bed.alarmTime).toBe("07:00");
  });

  it("is refused when Claude's access to Sleep is off", async () => {
    setClaudeAccess(ownerId, "sleep", false);
    const client = await mcpClient(newToken("write"));
    const result = await client.callTool({ name: "get_bedtime", arguments: {} });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("Sleep is switched off");
  });
});
