import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { settings, users } from "@/db/schema";
import * as habits from "@/server/services/habits";
import { freshDb } from "./helpers";

const sent = vi.hoisted(() => [] as { title: string; body: string; tag: string }[]);
vi.mock("@/server/push", () => ({
  pushEnabled: () => true,
  sendToAllDevices: async (message: { title: string; body: string; tag: string }) => {
    sent.push(message);
    return { sent: 1, failed: 0, removed: 0 };
  },
}));
const { runTick } = await import("@/server/scheduler");

const at = (iso: string) => vi.setSystemTime(new Date(iso));

beforeEach(() => {
  freshDb();
  sent.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-16T12:00:00Z");
  const user = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId: user.id, morningOn: false, eveningOn: false }).run();
});
afterEach(() => vi.useRealTimers());

describe("scheduler", () => {
  it("sends the streak push once at 22:30 for an open habit with a streak", async () => {
    const read = habits.createHabit({ name: "Read" });
    habits.setHabitLog(read.id, "2026-12-15", 1);
    habits.createHabit({ name: "New" });
    at("2026-12-16T22:30:00Z");
    await runTick();
    await runTick();
    expect(sent.map((m) => [m.tag, m.body])).toEqual([["streak:2026-12-16", "Read is still open. Tick it before 04:00 to keep your 1-day streak."]]);
  });

  it("doesn't remind skipped or paused habits", async () => {
    const read = habits.createHabit({ name: "Read", reminderTime: "18:00" });
    const walk = habits.createHabit({ name: "Walk", reminderTime: "18:00" });
    const run = habits.createHabit({ name: "Run", reminderTime: "18:00" });
    habits.skipDay(read.id, "2026-12-16");
    habits.pauseHabit(walk.id, "2026-12-20");
    at("2026-12-16T18:00:00Z");
    await runTick();
    expect(sent.map((m) => m.tag)).toEqual([`habit:${run.id}:2026-12-16`]);
  });
});
