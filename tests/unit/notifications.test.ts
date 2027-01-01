import { describe, expect, it } from "vitest";
import {
  dueNotifications,
  isQuiet,
  streakRiskSentence,
  withinSoftCap,
  type DueNotification,
  type NotificationSettings,
  type ReminderHabit,
  type ReminderTask,
} from "@/lib/notifications";

const settings: NotificationSettings = {
  dayEndHour: 4,
  morningTime: "08:00",
  morningOn: true,
  streakAlertOn: false,
  streakAlertTime: "22:30",
  reviewOn: false,
  reviewDay: 6,
  reviewTime: "19:00",
  parcelsOn: true,
  allDayTime: "09:00",
  renewalDays: 2,
  birthdaysOn: true,
  birthdayDays: 14,
  dailyLimitOn: true,
  dailyLimit: 3,
  quietOn: true,
  quietFrom: "22:00",
  quietUntil: "08:00",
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
  streakGroup: null,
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
    settings: { ...settings, morningOn: false, ...over.settings },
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
    expect(run("2026-12-11T18:00:00Z", { habits: [h] })[0].body).toBe("Your 18:00 reminder. 2 of 8 glasses so far today.");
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
    expect(n.body).toBe("Due today at 15:00. You set a reminder 15 min before.");
    expect(n.essential).toBe(true);
  });

  it("reminds all-day tasks at 09:00, or the day before", () => {
    expect(run("2026-12-11T09:00:00Z", { tasks: [task({ reminderOffsetMin: 0 })] })).toHaveLength(1);
    const evening = { allDayTime: "19:30" };
    expect(run("2026-12-11T09:00:00Z", { settings: evening, tasks: [task({ reminderOffsetMin: 0 })] })).toHaveLength(0);
    expect(run("2026-12-11T19:30:00Z", { settings: evening, tasks: [task({ reminderOffsetMin: 0 })] })).toHaveLength(1);
    const [n] = run("2026-12-10T09:00:00Z", { tasks: [task({ reminderOffsetMin: 1440 })] });
    expect(n.body).toBe("Due tomorrow. You set a reminder 1 day before.");
    expect(n.essential).toBe(false);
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
    expect(n.body).toBe("Your 08:00 summary. Nothing planned for today.");
  });

  it("respects morningOn false", () => {
    expect(run("2026-12-11T08:00:00Z", { habits: [habit()] })).toHaveLength(0);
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
    const water = habit({ id: 3, name: "Drink water", type: "count", currentStreak: 2 });
    expect(streakRiskSentence([meditate, water, { ...meditate, id: 2, name: "Read" }], 4)).toEqual({
      lead: "Meditate, Drink water and Read",
      rest: " are still open. Finish them before 04:00 to keep their streaks.",
    });
  });
});

describe("habits that share a streak", () => {
  const linked = [habit({ id: 1, name: "Work on trading", currentStreak: 14, streakGroup: 1 }), habit({ id: 2, name: "Work on QuotePaid", currentStreak: 14, streakGroup: 1 })];

  it("are one habit in the summary and named once in the alert", () => {
    const [morning] = run("2026-12-11T08:00:00Z", { settings: { morningOn: true }, habits: linked });
    expect(morning.body).toBe("Your 08:00 summary. 1 habit · 0 tasks due\nWork on trading or Work on QuotePaid");
    const [alert] = run("2026-12-11T22:30:00Z", { settings: { streakAlertOn: true }, habits: linked });
    expect(alert.body).toBe("Work on trading or Work on QuotePaid is still open. Tick one before 04:00 to keep your 14-day streak.");
  });
});

describe("a birthday", () => {
  const birthday = { id: 3, name: "Aoife", date: "2026-12-25", daysLeft: 14, turns: 21, gifts: ["Lilies", "A map of Howth"] };
  const at = (now: string, birthdays = [birthday], over: Partial<NotificationSettings> = {}) => dueNotifications({ now: new Date(now), settings: { ...settings, ...over }, habits: [], tasks: [], birthdays }).filter((n) => n.key.startsWith("birthday"));

  it("is said once, 14 days before, with the reason and what he thought of", () => {
    expect(at("2026-12-11T09:00:00Z")).toEqual([
      { key: "birthday:3:2026-12-25", title: "Aoife’s birthday is in 14 days", body: "Turning 21 on Fri 25 Dec, so there’s time for a present. You thought of Lilies, A map of Howth.", url: "/brain/people/3", essential: true },
    ]);
    expect(at("2026-12-11T09:20:00Z")).toEqual([]);
    expect(at("2026-12-11T09:00:00Z", [{ ...birthday, daysLeft: 13 }])).toEqual([]);
  });

  it("comes as many days before as he set, at his time, and not when it's off", () => {
    expect(at("2026-12-11T18:30:00Z", [{ ...birthday, daysLeft: 1 }], { birthdayDays: 1, allDayTime: "18:30" })).toMatchObject([{ title: "Aoife’s birthday is tomorrow", body: "Turning 21 on Fri 25 Dec. You thought of Lilies, A map of Howth." }]);
    expect(at("2026-12-11T09:00:00Z", [{ ...birthday, daysLeft: 0 }], { birthdayDays: 0 })[0].title).toBe("Aoife’s birthday is today");
    expect(at("2026-12-11T09:00:00Z", [birthday], { birthdayDays: 7 })).toEqual([]);
    expect(at("2026-12-11T09:00:00Z", [birthday], { birthdaysOn: false })).toEqual([]);
  });

  it("works without a year or any ideas", () => {
    expect(at("2026-12-11T09:00:00Z", [{ ...birthday, turns: null as unknown as number, gifts: [] }])[0].body).toBe("It’s on Fri 25 Dec, so there’s time for a present. No gift ideas saved yet.");
  });
});

describe("quiet hours", () => {
  const quiet = (iso: string, over: Partial<NotificationSettings> = {}) => isQuiet(new Date(iso), { ...settings, ...over });

  it("go past midnight, or stay within a day", () => {
    expect(["21:59", "22:00", "03:00", "07:59", "08:00"].map((time) => quiet(`2026-12-11T${time}:00Z`))).toEqual([false, true, true, true, false]);
    expect(["12:59", "13:00", "14:59", "15:00"].map((time) => quiet(`2026-12-11T${time}:00Z`, { quietFrom: "13:00", quietUntil: "15:00" }))).toEqual([false, true, true, false]);
  });

  it("are none when switched off, or with the same time twice", () => {
    expect(quiet("2026-12-11T23:00:00Z", { quietOn: false })).toBe(false);
    expect(quiet("2026-12-11T22:00:00Z", { quietUntil: "22:00" })).toBe(false);
  });

  it("hold back parcels and a missed backup, and leave a reminder he set", () => {
    const now = new Date("2026-12-11T23:00:00Z");
    const missed = { newestAt: new Date("2026-12-09T03:30:00Z"), checkedAt: new Date("2026-12-11T12:00:00Z") };
    const parcels = [{ id: 7, name: "Lamp", courier: "DPD", status: "collect" as const, subStatus: null, statusAt: now, eventAt: null }];
    const keys = (quietOn: boolean) => dueNotifications({ now, settings: { ...settings, quietOn }, habits: [habit({ reminderTime: "23:00" })], tasks: [], parcels, backup: missed }).map((n) => n.key);
    expect(keys(true)).toEqual(["habit:1:2026-12-11"]);
    expect(keys(false)).toEqual(["habit:1:2026-12-11", "parcel:7:collect", "backup:2026-12-11"]);
  });
});

describe("the daily soft cap", () => {
  const note = (key: string, essential = false): DueNotification => ({ key, title: key, body: "", url: "/", essential });

  it("lets as many a day through as he set, essential ones always", () => {
    const due = [note("a"), note("deadline", true), note("b"), note("c"), note("d")];
    expect(withinSoftCap(due, 0, 3).map((n) => n.key)).toEqual(["a", "deadline", "b", "c"]);
    expect(withinSoftCap(due, 2, 3).map((n) => n.key)).toEqual(["a", "deadline"]);
    expect(withinSoftCap(due, 5, 3).map((n) => n.key)).toEqual(["deadline"]);
    expect(withinSoftCap(due, 0, 1).map((n) => n.key)).toEqual(["a", "deadline"]);
    expect(withinSoftCap(due, 50, null)).toEqual(due);
  });

  it("gives every notification a reason", () => {
    const all = dueNotifications({
      now: new Date("2026-12-11T18:00:00Z"),
      settings: { ...settings, morningTime: "18:00", streakAlertOn: true, streakAlertTime: "18:00" },
      habits: [
        habit({ reminderTime: "18:00", currentStreak: 3 }),
        habit({ id: 2, name: "Run", reminderTime: "18:00", streakUnit: "week", weekProgress: { done: 1, target: 3 } }),
      ],
      tasks: [task({ dueTime: "18:15", reminderOffsetMin: 15 })],
    });
    expect(all.map((n) => n.body)).toEqual([
      "Your 18:00 summary. 2 habits · 1 task due\nRead, Run, Call bank",
      "Your 18:00 reminder. Not done yet today.",
      "Your 18:00 reminder. It's a must today: 1 of 3 this week.",
      "Read is still open. Tick it before 04:00 to keep your 3-day streak.",
      "Due today at 18:15. You set a reminder 15 min before.",
    ]);
  });

  it("never nudges for breaks or hyperfocus", () => {
    const all = dueNotifications({ now: new Date("2026-12-11T18:00:00Z"), settings, habits: [habit()], tasks: [] });
    expect(all.every((n) => !/break|hyperfocus|rest/i.test(n.title + n.body))).toBe(true);
  });
});
