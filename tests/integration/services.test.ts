import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { apiTokens, habitLogs, habits as habitsTable, tasks, users } from "@/db/schema";
import * as habits from "@/server/services/habits";
import * as lists from "@/server/services/lists";
import { currentDay, updateSettings } from "@/server/services/settings";
import * as taskService from "@/server/services/tasks";
import { getToday } from "@/server/services/today";
import { createToken, listTokens, revokeToken, verifyToken } from "@/server/services/tokens";
import { freshDb } from "./helpers";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const fails = (fn: () => unknown, code: string, message?: string) => {
  try {
    fn();
  } catch (e) {
    const error = e as { code: string; message: string };
    expect(error.code).toBe(code);
    if (message) expect(error.message).toBe(message);
    return;
  }
  throw new Error("Expected a ServiceError");
};

describe("habits", () => {
  it("applies defaults when only a name is given", () => {
    const h = habits.createHabit({ name: "Read" });
    expect(h).toMatchObject({
      name: "Read", emoji: "", type: "check", target: 1, unit: null, schedule: "daily",
      weekdays: 127, reminderTime: null, archived: false,
    });
  });

  it("keeps target and unit of a count habit", () => {
    const h = habits.createHabit({ name: "Water", type: "count", target: 8, unit: "glasses" });
    expect(h).toMatchObject({ target: 8, unit: "glasses" });
  });

  it("forces target 1 and no unit on a check habit", () => {
    const h = habits.createHabit({ name: "Run", type: "check", target: 5, unit: "km" });
    expect(h).toMatchObject({ target: 1, unit: null });
  });

  it("refuses a weekdays schedule with no days", () => {
    fails(() => habits.createHabit({ name: "x", schedule: "weekdays", weekdays: 0 }), "invalid", "Pick at least one day.");
  });

  it("leaves other fields alone when updating the name", () => {
    const h = habits.createHabit({
      name: "Water", emoji: "💧", type: "count", target: 8, unit: "glasses",
      schedule: "weekdays", weekdays: 21, reminderTime: "09:30",
    });
    const u = habits.updateHabit(h.id, { name: "Drink" });
    expect(u).toMatchObject({
      name: "Drink", emoji: "💧", type: "count", target: 8, unit: "glasses",
      schedule: "weekdays", weekdays: 21, reminderTime: "09:30",
    });
  });

  it("refuses an empty patch and unknown ids", () => {
    const h = habits.createHabit({ name: "a" });
    fails(() => habits.updateHabit(h.id, {}), "invalid", "Nothing to change.");
    fails(() => habits.updateHabit(999, { name: "b" }), "not_found");
    fails(() => habits.getHabit(999), "not_found");
  });

  it("keeps the first archivedAt when archiving twice, and unarchive clears it", () => {
    const h = habits.createHabit({ name: "a" });
    const at = () => getDb().select().from(habitsTable).where(eq(habitsTable.id, h.id)).get()!.archivedAt;
    expect(habits.setHabitArchived(h.id, true).archived).toBe(true);
    const first = at();
    expect(first).toBeInstanceOf(Date);
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    habits.setHabitArchived(h.id, true);
    expect(at()?.getTime()).toBe(first!.getTime());
    expect(habits.setHabitArchived(h.id, false).archived).toBe(false);
    expect(at()).toBeNull();
  });

  it("sets, replaces and clears logs, and updates the streak", () => {
    const h = habits.createHabit({ name: "Water", type: "count", target: 3 });
    let s = habits.setHabitLog(h.id, "2026-12-13", 2);
    expect(s).toMatchObject({ todayValue: 2, doneToday: false });
    s = habits.setHabitLog(h.id, "2026-12-13", 3);
    expect(s).toMatchObject({ todayValue: 3, doneToday: true, currentStreak: 1 });
    expect(getDb().select().from(habitLogs).all()).toHaveLength(1);
    habits.setHabitLog(h.id, "2026-12-12", 3);
    expect(habits.getHabit(h.id).currentStreak).toBe(2);
    s = habits.setHabitLog(h.id, "2026-12-13", 0);
    expect(s.todayValue).toBe(0);
    expect(getDb().select().from(habitLogs).all()).toHaveLength(1);
  });

  it("refuses future, malformed and negative log values", () => {
    const h = habits.createHabit({ name: "a" });
    fails(() => habits.setHabitLog(h.id, "2026-12-14", 1), "invalid");
    fails(() => habits.setHabitLog(h.id, "2026-13-45", 1), "invalid");
    fails(() => habits.setHabitLog(h.id, "yesterday", 1), "invalid");
    fails(() => habits.setHabitLog(h.id, "2026-12-13", -1), "invalid");
    fails(() => habits.setHabitLog(999, "2026-12-13", 1), "not_found");
    expect(getDb().select().from(habitLogs).all()).toHaveLength(0);
  });
});

describe("tasks", () => {
  const row = (id: number) => getDb().select().from(tasks).where(eq(tasks.id, id)).get();

  it("puts new tasks in the Inbox with defaults and increasing sortOrder", () => {
    const a = taskService.createTask({ title: "A" });
    const b = taskService.createTask({ title: "B" });
    expect(a).toMatchObject({
      listId: lists.inboxId(), listName: "Inbox", notes: "", priority: 0,
      dueDate: null, dueTime: null, reminderOffsetMin: null, completed: false,
    });
    expect(row(b.id)!.sortOrder).toBe(row(a.id)!.sortOrder + 1);
    const l = lists.createList("Work");
    const c = taskService.createTask({ title: "C", listId: l.id });
    expect(row(c.id)!.sortOrder).toBe(0);
  });

  it("refuses a due time without a due date on create and update", () => {
    fails(() => taskService.createTask({ title: "x", dueTime: "09:00" }), "invalid");
    fails(() => taskService.createTask({ title: "x", reminderOffsetMin: 15 }), "invalid");
    const t = taskService.createTask({ title: "x" });
    fails(() => taskService.updateTask(t.id, { dueTime: "09:00" }), "invalid");
  });

  it("clears the time and reminder when the due date is cleared", () => {
    const t = taskService.createTask({ title: "x", dueDate: "2026-12-20", dueTime: "09:00", reminderOffsetMin: 15 });
    const u = taskService.updateTask(t.id, { dueDate: null });
    expect(u).toMatchObject({ dueDate: null, dueTime: null, reminderOffsetMin: null });
  });

  it("leaves other fields alone when patching the title", () => {
    const l = lists.createList("Work");
    const t = taskService.createTask({
      title: "x", notes: "n", priority: 2, listId: l.id, dueDate: "2026-12-20", dueTime: "09:00", reminderOffsetMin: 60,
    });
    expect(taskService.updateTask(t.id, { title: "y" })).toMatchObject({
      title: "y", notes: "n", priority: 2, listId: l.id, dueDate: "2026-12-20", dueTime: "09:00", reminderOffsetMin: 60,
    });
  });

  it("refuses an unknown list", () => {
    fails(() => taskService.createTask({ title: "x", listId: 999 }), "not_found");
    const t = taskService.createTask({ title: "x" });
    fails(() => taskService.updateTask(t.id, { listId: 999 }), "not_found");
  });

  it("keeps the first completedAt and reopens", () => {
    const t = taskService.createTask({ title: "x" });
    expect(taskService.setTaskCompleted(t.id, true).completed).toBe(true);
    const first = row(t.id)!.completedAt!;
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    taskService.setTaskCompleted(t.id, true);
    expect(row(t.id)!.completedAt!.getTime()).toBe(first.getTime());
    expect(taskService.setTaskCompleted(t.id, false).completed).toBe(false);
    expect(row(t.id)!.completedAt).toBeNull();
  });

  it("soft deletes, restores, and not_found for deleted tasks", () => {
    const t = taskService.createTask({ title: "x" });
    taskService.deleteTask(t.id);
    expect(row(t.id)!.deletedAt).toBeInstanceOf(Date);
    fails(() => taskService.updateTask(t.id, { title: "y" }), "not_found");
    fails(() => taskService.setTaskCompleted(t.id, true), "not_found");
    fails(() => taskService.deleteTask(t.id), "not_found");
    expect(taskService.listTasks({ status: "all" })).toHaveLength(0);
    taskService.restoreTask(t.id);
    expect(row(t.id)!.deletedAt).toBeNull();
    expect(taskService.listTasks()).toHaveLength(1);
  });

  it("purges only tasks deleted more than 30 days ago", () => {
    const old = taskService.createTask({ title: "old" });
    const recent = taskService.createTask({ title: "recent" });
    const other = taskService.createTask({ title: "other" });
    const day = 86_400_000;
    getDb().update(tasks).set({ deletedAt: new Date(Date.now() - 31 * day) }).where(eq(tasks.id, old.id)).run();
    getDb().update(tasks).set({ deletedAt: new Date(Date.now() - 29 * day) }).where(eq(tasks.id, recent.id)).run();
    taskService.deleteTask(other.id);
    expect(row(old.id)).toBeUndefined();
    expect(row(recent.id)).toBeDefined();
    expect(row(other.id)).toBeDefined();
  });

  it("createTasks is all-or-nothing", () => {
    try {
      taskService.createTasks([{ title: "a" }, { title: "b" }, { title: "c", listId: 999 }]);
      throw new Error("should fail");
    } catch (e) {
      const error = e as { code: string; message: string };
      expect(error.code).toBe("not_found");
      expect(error.message.startsWith("Task 3:")).toBe(true);
    }
    expect(getDb().select().from(tasks).all()).toHaveLength(0);
    expect(taskService.createTasks([{ title: "a" }, { title: "b" }])).toHaveLength(2);
  });

  describe("listTasks", () => {
    it("filters by status", () => {
      const a = taskService.createTask({ title: "open" });
      const b = taskService.createTask({ title: "done" });
      taskService.setTaskCompleted(b.id, true);
      expect(taskService.listTasks().map((t) => t.id)).toEqual([a.id]);
      expect(taskService.listTasks({ status: "completed" }).map((t) => t.id)).toEqual([b.id]);
      expect(taskService.listTasks({ status: "all" })).toHaveLength(2);
    });

    it("filters by list, due range, limit and orders dateless last", () => {
      const l = lists.createList("Work");
      const none = taskService.createTask({ title: "none" });
      const late = taskService.createTask({ title: "late", dueDate: "2026-12-20" });
      const early = taskService.createTask({ title: "early", dueDate: "2026-12-15", listId: l.id });
      expect(taskService.listTasks().map((t) => t.id)).toEqual([early.id, late.id, none.id]);
      expect(taskService.listTasks({ listId: l.id }).map((t) => t.id)).toEqual([early.id]);
      expect(taskService.listTasks({ dueFrom: "2026-12-16" }).map((t) => t.id)).toEqual([late.id]);
      expect(taskService.listTasks({ dueTo: "2026-12-16" }).map((t) => t.id)).toEqual([early.id]);
      expect(taskService.listTasks({ limit: 2 })).toHaveLength(2);
      fails(() => taskService.listTasks({ listId: 999 }), "not_found");
    });

    it("searches title and notes case-insensitively with literal % and _", () => {
      const a = taskService.createTask({ title: "Buy MILK" });
      const b = taskService.createTask({ title: "x", notes: "get milk too" });
      const c = taskService.createTask({ title: "100% done" });
      const d = taskService.createTask({ title: "a_b" });
      taskService.createTask({ title: "axb" });
      const ids = (search: string) => taskService.listTasks({ search }).map((t) => t.id).sort();
      expect(ids("milk")).toEqual([a.id, b.id].sort());
      expect(ids("%")).toEqual([c.id]);
      expect(ids("_")).toEqual([d.id]);
    });
  });

  it("snoozes an open task to tomorrow and ignores completed ones", () => {
    const t = taskService.createTask({ title: "x", dueDate: "2026-12-10", dueTime: "09:00" });
    taskService.snoozeTask(t.id);
    expect(row(t.id)).toMatchObject({ dueDate: "2026-12-14", dueTime: "09:00" });
    taskService.setTaskCompleted(t.id, true);
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    taskService.snoozeTask(t.id);
    expect(row(t.id)!.dueDate).toBe("2026-12-14");
  });
});

describe("lists", () => {
  it("moves tasks to the Inbox when a list is deleted", () => {
    const l = lists.createList("Work");
    const t = taskService.createTask({ title: "x", listId: l.id });
    lists.deleteList(l.id);
    expect(taskService.listTasks().find((x) => x.id === t.id)?.listName).toBe("Inbox");
    expect(lists.listLists()).toHaveLength(1);
  });

  it("protects the Inbox", () => {
    const inbox = lists.inboxId();
    fails(() => lists.deleteList(inbox), "invalid");
    lists.renameList(inbox, "Renamed");
    expect(lists.listLists()[0].name).toBe("Inbox");
  });

  it("openCount excludes completed and deleted tasks", () => {
    const l = lists.createList("Work");
    taskService.createTask({ title: "a", listId: l.id });
    const b = taskService.createTask({ title: "b", listId: l.id });
    const c = taskService.createTask({ title: "c", listId: l.id });
    taskService.setTaskCompleted(b.id, true);
    taskService.deleteTask(c.id);
    expect(lists.listLists().find((x) => x.id === l.id)!.openCount).toBe(1);
  });
});

describe("settings and today", () => {
  const user = () =>
    getDb().insert(users).values({ username: "u", passwordHash: "x" }).returning({ id: users.id }).get().id;

  it("currentDay follows the day-end hour", () => {
    const early = new Date("2026-12-13T01:30:00Z");
    expect(currentDay(early)).toBe("2026-12-12");
    updateSettings(user(), { dayEndHour: 0 });
    expect(currentDay(early)).toBe("2026-12-13");
    expect(currentDay()).toBe("2026-12-13");
  });

  it("uses the default day end at 01:30 via the clock", () => {
    vi.setSystemTime(new Date("2026-12-13T01:30:00Z"));
    expect(currentDay()).toBe("2026-12-12");
  });

  it("getToday splits overdue and due today and omits archived and unscheduled habits", () => {
    const over = taskService.createTask({ title: "over", dueDate: "2026-12-10" });
    const due = taskService.createTask({ title: "due", dueDate: "2026-12-13" });
    taskService.createTask({ title: "later", dueDate: "2026-12-14" });
    taskService.createTask({ title: "nodate" });
    const shown = habits.createHabit({ name: "shown" });
    const archived = habits.createHabit({ name: "archived" });
    habits.setHabitArchived(archived.id, true);
    // 2026-12-13 is a Sunday: Monday-only is not scheduled
    habits.createHabit({ name: "monday", schedule: "weekdays", weekdays: 1 });
    const today = getToday("2026-12-13");
    expect(today.overdue.map((t) => t.id)).toEqual([over.id]);
    expect(today.dueToday.map((t) => t.id)).toEqual([due.id]);
    expect(today.habits.map((h) => h.id)).toEqual([shown.id]);
  });
});

describe("tokens", () => {
  it("stores only a hash of a habit_ token", () => {
    const { token } = createToken({ name: "t", scope: "read" });
    expect(token.startsWith("habit_")).toBe(true);
    const row = getDb().select().from(apiTokens).get()!;
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("verifies right tokens only", () => {
    const { token } = createToken({ name: "t", scope: "write" });
    expect(verifyToken(token)?.scope).toBe("write");
    expect(verifyToken(token + "x")).toBeNull();
    expect(verifyToken("habit_wrong")).toBeNull();
    expect(verifyToken("nope")).toBeNull();
    const id = listTokens()[0].id;
    revokeToken(id);
    expect(verifyToken(token)).toBeNull();
  });

  it("sets lastUsedAt and rewrites it at most once a minute", () => {
    const { token } = createToken({ name: "t", scope: "read" });
    const used = () => getDb().select().from(apiTokens).get()!.lastUsedAt?.getTime();
    expect(used()).toBeUndefined();
    const t0 = new Date("2026-12-13T12:00:00Z");
    verifyToken(token, t0);
    expect(used()).toBe(t0.getTime());
    verifyToken(token, new Date(t0.getTime() + 30_000));
    expect(used()).toBe(t0.getTime());
    verifyToken(token, new Date(t0.getTime() + 60_000));
    expect(used()).toBe(t0.getTime() + 60_000);
  });

  it("revoking twice is not_found and listTokens hides revoked", () => {
    createToken({ name: "a", scope: "read" });
    createToken({ name: "b", scope: "read" });
    const [newest] = listTokens();
    revokeToken(newest.id);
    fails(() => revokeToken(newest.id), "not_found");
    expect(listTokens().map((t) => t.name)).toEqual(["a"]);
  });
});
