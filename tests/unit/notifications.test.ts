import { describe, expect, it } from "vitest";
import {
  dueNotifications,
  streakRiskSentence,
  type NotificationSettings,
  type ReminderHabit,
  type ReminderTask,
} from "@/lib/notifications";

const settings: NotificationSettings = {
  dayEndHour: 4,
  morningTime: "08:00",
  morningOn: true,
  eveningTime: "21:00",
  eveningOn: true,
  streakAlertOn: false,
  streakAlertTime: "22:30",
};

const habit = (over: Partial<ReminderHabit> = {}): ReminderHabit => ({
  id: 1,
  name: "Read",
  emoji: "",
  unit: null,
  type: "check",
  target: 1,
  reminderTime: null,
  todayValue: 0,
  dueToday: true,
  doneToday: false,
  streakUnit: "day",
  currentStreak: 0,
  ...over,
});

const task = (over: Partial<ReminderTask> = {}): ReminderTask => ({
  id: 7,
  title: "Call bank",
  dueDate: "2026-12-11",
  dueTime: null,
  reminderOffsetMin: null,
  ...over,
});

const run = (
  iso: string,
  over: { settings?: Partial<NotificationSettings>; habits?: ReminderHabit[]; tasks?: ReminderTask[] } = {},
) =>
  dueNotifications({
    now: new Date(iso),
    settings: { ...settings, morningOn: false, eveningOn: false, ...over.settings },
    habits: over.habits ?? [],
    tasks: over.tasks ?? [],
  });

describe("habit reminders", () => {
  const habits = [habit({ reminderTime: "18:00" })];

  it("fires at the time, catches up for 14 minutes, not before or after", () => {
    const first = run("2026-12-11T18:00:00Z", { habits });
    expect(first.map((n) => n.key)).toEqual(["habit:1:2026-12-11"]);
    expect(run("2026-12-11T18:14:00Z", { habits })).toHaveLength(1);
    expect(run("2026-12-11T18:15:00Z", { habits })).toHaveLength(0);
    expect(run("2026-12-11T17:59:00Z", { habits })).toHaveLength(0);
  });

  it("is not sent when a check habit is done", () => {
    expect(run("2026-12-11T18:00:00Z", { habits: [habit({ reminderTime: "18:00", todayValue: 1, doneToday: true })] })).toHaveLength(0);
  });

  it("is not sent when a count habit reached its target", () => {
    const h = habit({ type: "count", target: 8, unit: "glasses", reminderTime: "18:00", todayValue: 8, doneToday: true });
    expect(run("2026-12-11T18:00:00Z", { habits: [h] })).toHaveLength(0);
  });

  it("shows progress for a count habit below target", () => {
    const h = habit({ type: "count", target: 8, unit: "glasses", reminderTime: "18:00", todayValue: 2 });
    expect(run("2026-12-11T18:00:00Z", { habits: [h] })[0].body).toBe("2 of 8 glasses so far today.");
  });

  it("is not sent when unscheduled today", () => {
    // 2026-12-11 is a Friday (bit 4); allow Monday only.
    const h = habit({ reminderTime: "18:00", dueToday: false });
    expect(run("2026-12-11T18:00:00Z", { habits: [h] })).toHaveLength(0);
  });

  it("follows summer time", () => {
    const h = habit({ reminderTime: "09:00" });
    expect(run("2026-07-01T08:00:00Z", { habits: [h] }).map((n) => n.key)).toEqual(["habit:1:2026-07-01"]);
    expect(run("2026-07-01T09:00:00Z", { habits: [h] })).toHaveLength(0);
  });

  it("treats times before the day end as part of the previous day", () => {
    const h = habit({ reminderTime: "01:00" });
    expect(run("2026-12-12T01:00:00Z", { habits: [h] }).map((n) => n.key)).toEqual(["habit:1:2026-12-11"]);
  });
});

describe("task reminders", () => {
  it("fires before a timed task", () => {
    const t = task({ dueTime: "15:00", reminderOffsetMin: 15 });
    expect(run("2026-12-11T14:44:00Z", { tasks: [t] })).toHaveLength(0);
    const [n] = run("2026-12-11T14:45:00Z", { tasks: [t] });
    expect(n.key).toBe("task:7:2026-12-11T15:00:15");
    expect(n.body).toBe("Due today at 15:00");
  });

  it("reminds all-day tasks at 09:00, or the day before", () => {
    expect(run("2026-12-11T09:00:00Z", { tasks: [task({ reminderOffsetMin: 0 })] })).toHaveLength(1);
    const [n] = run("2026-12-10T09:00:00Z", { tasks: [task({ reminderOffsetMin: 1440 })] });
    expect(n.body).toBe("Due tomorrow");
  });

  it("sends nothing without an offset or due date", () => {
    expect(run("2026-12-11T09:00:00Z", { tasks: [task({ reminderOffsetMin: null })] })).toHaveLength(0);
    expect(run("2026-12-11T09:00:00Z", { tasks: [task({ dueDate: null, reminderOffsetMin: 0 })] })).toHaveLength(0);
  });
});

describe("summaries", () => {
  it("sends the morning summary with counts and overdue tasks", () => {
    const [n] = run("2026-12-11T08:00:00Z", {
      settings: { morningOn: true },
      habits: [habit(), habit({ id: 2, name: "Run" })],
      tasks: [task(), task({ id: 8, dueDate: "2026-12-09" })],
    });
    expect(n.key).toBe("morning:2026-12-11");
    expect(n.body).toContain("2 habits");
    expect(n.body).toContain("2 tasks due (1 overdue)");
  });

  it("says when nothing is planned", () => {
    const [n] = run("2026-12-11T08:00:00Z", { settings: { morningOn: true } });
    expect(n.body).toBe("Nothing planned for today.");
  });

  it("respects morningOn false", () => {
    expect(run("2026-12-11T08:00:00Z", { habits: [habit()] })).toHaveLength(0);
  });

  it("sends the evening summary only while a habit is undone", () => {
    const on = { settings: { eveningOn: true } };
    expect(run("2026-12-11T21:00:00Z", { ...on, habits: [habit()] }).map((n) => n.key)).toEqual(["evening:2026-12-11"]);
    expect(run("2026-12-11T21:00:00Z", { ...on, habits: [habit({ todayValue: 1, doneToday: true })] })).toHaveLength(0);
  });
});

describe("streak at risk", () => {
  const on = { settings: { streakAlertOn: true } };
  const meditate = habit({ name: "Meditate", currentStreak: 4 });

  it("sends one push at the time when a habit with a streak is still open", () => {
    const sent = run("2026-12-11T22:30:00Z", { ...on, habits: [meditate, habit({ id: 2, name: "Read", currentStreak: 0 })] });
    expect(sent.map((n) => [n.key, n.body])).toEqual([
      ["streak:2026-12-11", "Meditate is still open. Tick it before 04:00 to keep your 4-day streak."],
    ]);
    expect(run("2026-12-11T22:29:00Z", { ...on, habits: [meditate] })).toHaveLength(0);
  });

  it("leaves out done, skipped or paused habits, weekly ones, and is off when turned off", () => {
    const at = "2026-12-11T22:30:00Z";
    expect(run(at, { ...on, habits: [{ ...meditate, doneToday: true }] })).toHaveLength(0);
    expect(run(at, { ...on, habits: [{ ...meditate, dueToday: false }] })).toHaveLength(0);
    expect(run(at, { ...on, habits: [{ ...meditate, streakUnit: "week" }] })).toHaveLength(0);
    expect(run(at, { habits: [meditate] })).toHaveLength(0);
  });

  it("names several habits", () => {
    const water = habit({ name: "Drink water", type: "count", currentStreak: 2 });
    expect(streakRiskSentence([meditate, water, { ...meditate, name: "Read" }], 4)).toEqual({
      lead: "Meditate, Drink water and Read",
      rest: " are still open. Finish them before 04:00 to keep their streaks.",
    });
  });
});
