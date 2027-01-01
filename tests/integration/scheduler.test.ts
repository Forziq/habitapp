import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { parcels, settings, users } from "@/db/schema";
import * as habits from "@/server/services/habits";
import { createParcel, markArrived } from "@/server/services/parcels";
import { addPerson } from "@/server/services/people";
import { saveQuarter } from "@/server/services/quarter-reviews";
import { saveReview } from "@/server/services/reviews";
import { createTask } from "@/server/services/tasks";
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
  getDb().insert(settings).values({ userId: user.id, morningOn: false }).run();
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

  it("sends the streak push after a full day, and nothing at 21:00", async () => {
    // His settings: the summary and two reminders are the three a day the cap lets through.
    getDb().update(settings).set({ morningOn: true, morningTime: "10:00", streakAlertTime: "22:30" }).run();
    const trading = habits.createHabit({ name: "Work on trading", reminderTime: "15:00" });
    const quotePaid = habits.createHabit({ name: "Work on QuotePaid", reminderTime: "19:00", sharesStreakWith: trading.id });
    habits.setHabitLog(trading.id, "2026-12-15", 1);
    for (let minute = 4 * 60; minute < 28 * 60; minute += 10) {
      at(new Date(Date.UTC(2026, 11, 16, 0, minute)).toISOString());
      await runTick();
    }
    expect(sent.map((m) => m.tag)).toEqual(["morning:2026-12-16", `habit:${trading.id}:2026-12-16`, `habit:${quotePaid.id}:2026-12-16`, "streak:2026-12-16"]);
    expect(sent[3].body).toBe("Work on trading or Work on QuotePaid is still open. Tick one before 04:00 to keep your 1-day streak.");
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

  it("sends the weekly review once on its day, even past the soft cap, unless it's saved", async () => {
    for (const name of ["A", "B", "C"]) habits.createHabit({ name, reminderTime: "18:00" });
    at("2026-12-20T18:00:00Z");
    await runTick();
    at("2026-12-20T19:00:00Z");
    await runTick();
    await runTick();
    expect(sent).toHaveLength(4);
    expect(sent[3]).toMatchObject({ tag: "review:2026-12-14", title: "Your weekly review", url: "/grow/reviews/week/2026-12-14/go", body: "Your Sunday 19:00 reminder. How the week went, then a day for next week's tasks." });
    at("2026-12-27T19:00:00Z");
    saveReview({ week: "2026-12-21" });
    await runTick();
    expect(sent).toHaveLength(4);
    getDb().update(settings).set({ reviewOn: false }).run();
    at("2027-01-03T19:00:00Z");
    await runTick();
    expect(sent).toHaveLength(4);
  });

  it("sends the quarterly review on the first day of a quarter, unless it's finished or switched off", async () => {
    at("2027-01-01T19:00:00Z");
    await runTick();
    await runTick();
    expect(sent).toEqual([
      expect.objectContaining({
        tag: "review:2027-Q1",
        title: "Your review for Q1 2027",
        url: "/grow/reviews/quarter/2027-Q1",
        body: "Your 19:00 reminder for the first day of a quarter. Say “Do my quarterly review” to Claude: it looks back on October to December, and all of 2026.",
      }),
    ]);
    at("2027-01-02T19:00:00Z");
    await runTick();
    expect(sent).toHaveLength(1);
    at("2027-04-01T18:00:00Z");
    saveQuarter({ quarter: "2027-Q2", done: true });
    await runTick();
    getDb().update(settings).set({ reviewOn: false }).run();
    at("2027-07-01T18:00:00Z");
    await runTick();
    expect(sent).toHaveLength(1);
  });

  it("sends at most three a day, but always a deadline today", async () => {
    for (const name of ["A", "B", "C", "D"]) habits.createHabit({ name, reminderTime: name === "A" ? "09:00" : "18:00" });
    createTask({ title: "Hand in essay", dueDate: "2026-12-16", dueTime: "18:30", reminderOffsetMin: 15 });
    createTask({ title: "Exam", dueDate: "2026-12-17", reminderOffsetMin: 1440 });
    at("2026-12-16T09:00:00Z"); // Exam's day-before reminder and A
    await runTick();
    at("2026-12-16T18:00:00Z"); // B, C and D: only one more fits
    await runTick();
    at("2026-12-16T18:15:00Z"); // the essay is due today: essential
    await runTick();
    expect(sent.map((m) => m.title)).toEqual(["A", "Exam", "B", "Hand in essay"]);
    // A new app day starts a new count.
    habits.updateHabit(1, { reminderTime: "09:00" });
    at("2026-12-17T09:00:00Z");
    await runTick();
    expect(sent.map((m) => m.title).slice(4)).toEqual(["A"]);
  });

  it("goes by the limit he set, or none", async () => {
    for (const name of ["A", "B", "C", "D", "E"]) habits.createHabit({ name, reminderTime: name < "C" ? "09:00" : "18:00" });
    getDb().update(settings).set({ dailyLimit: 1 }).run();
    at("2026-12-16T09:00:00Z");
    await runTick();
    expect(sent.map((m) => m.title)).toEqual(["A"]);
    getDb().update(settings).set({ dailyLimitOn: false }).run();
    at("2026-12-16T18:00:00Z");
    await runTick();
    expect(sent.map((m) => m.title)).toEqual(["A", "C", "D", "E"]);
  });

  it("reminds of a birthday as many days before as he set, further ahead than Today shows it", async () => {
    addPerson({ name: "Aoife", birthday: "01-15" });
    getDb().update(settings).set({ birthdayDays: 30, allDayTime: "10:15" }).run();
    at("2026-12-16T09:00:00Z");
    await runTick();
    expect(sent).toEqual([]);
    at("2026-12-16T10:15:00Z");
    await runTick();
    expect(sent.map((m) => m.title)).toEqual(["Aoife’s birthday is in 30 days"]);
  });

  it("reminds a weekly habit only on a must day", async () => {
    const run = habits.createHabit({ name: "Run", schedule: "weekly", perWeek: 2, reminderTime: "18:00" });
    at("2026-12-17T18:00:00Z"); // Thu: 2 needed, 4 days left
    await runTick();
    at("2026-12-19T18:00:00Z"); // Sat: 2 needed, 2 days left
    await runTick();
    expect(sent.map((m) => [m.tag, m.body])).toEqual([[`habit:${run.id}:2026-12-19`, "Your 18:00 reminder. It's a must today: 0 of 2 this week."]]);
  });

  it("tells him once about a parcel that's out or needs him, and not at night or when it's off", async () => {
    const news = (name: string, status: "out" | "collect") => {
      const { id } = createParcel({ name, number: `${name}12345`.toUpperCase() });
      getDb().update(parcels).set({ status, statusAt: new Date(), events: [{ at: new Date().toISOString(), text: "x", place: null }] }).where(eq(parcels.id, id)).run();
      return id;
    };
    for (const name of ["A", "B", "C"]) habits.createHabit({ name, reminderTime: "18:00" });
    at("2026-12-16T18:00:00Z");
    news("Shoes", "out");
    const lamp = news("Lamp", "collect");
    await runTick();
    await runTick();
    // Three a day are taken by the habits. The one that waits for him comes all the same.
    expect(sent.map((m) => m.tag)).toEqual(["habit:1:2026-12-16", "habit:2:2026-12-16", "habit:3:2026-12-16", `parcel:${lamp}:collect`]);
    at("2026-12-16T22:30:00Z");
    const kettle = news("Kettle", "collect");
    await runTick();
    expect(sent).toHaveLength(4);
    at("2026-12-17T08:00:00Z");
    markArrived(kettle);
    news("Books", "out");
    getDb().update(settings).set({ parcelsOn: false }).run();
    await runTick();
    expect(sent).toHaveLength(4);
    getDb().update(settings).set({ parcelsOn: true }).run();
    await runTick();
    expect(sent.slice(4).map((m) => [m.tag, "body" in m && m.body])).toEqual([["parcel:4:out", "The courier said so today at 08:00."]]);
  });
});
