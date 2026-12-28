// What Apple Reminders sees of the app, and what happens to changes made there. Each list is a
// collection of iCalendar to-dos; src/server/dav turns that into CalDAV.
import { createHash } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, max, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { davItems, settings, subtasks, tasks, type Activity, type Task } from "@/db/schema";
import { shortDate } from "@/lib/dates";
import { addDays, dublinInstant, isValidDate } from "@/lib/day";
import { notNeededToday } from "@/lib/habits";
import { buildTodo, readTodo, withChecklist, withoutChecklist, type ReadTodo } from "@/lib/vtodo";
import { calendarHost, taskUrl } from "@/server/calendar";
import { env } from "@/server/env";
import { recordActivity } from "./activity";
import { invalid, notFound, ServiceError } from "./errors";
import { getHabit, listHabits, setHabitLog } from "./habits";
import { listLists } from "./lists";
import { currentDay } from "./settings";
import { completeTask, createTask, deleteTask, MAX_NOTES, MAX_TITLE, reopenTask, restoreTask, updateTask, type TaskPatch } from "./tasks";
import { REMINDER_OFFSETS } from "./validation";

export const HABITS = "habits";
/** Done tasks stay in Reminders this long, so the lists there don't grow for ever. */
const COMPLETED_DAYS = 30;
/** A habit ticked on a device that was offline still counts for its own day, this many days later. */
const LATE_HABIT_DAYS = 7;
const UNTITLED = "New reminder";

/** key: the list's id, or "habits". */
export type Collection = { key: string; name: string };
/** name: how the reminder is called in URLs, without ".ics". */
export type Reminder = { name: string; document: string; etag: string; updatedAt: Date };
export type SyncState = { /** The number of the last sync that changed something here. */ seq: number; reminders: Reminder[] };
export type Changes = { seq: number; changed: Reminder[]; gone: string[] };

export function collections(): Collection[] {
  const lists = listLists().map(({ id, name }) => ({ key: String(id), name }));
  const withHabits = getDb().select({ on: settings.habitsInReminders }).from(settings).get()?.on;
  return withHabits ? [...lists, { key: HABITS, name: "Habits today" }] : lists;
}

function requireCollection(key: string): Collection {
  const found = collections().find((collection) => collection.key === key);
  if (!found) throw notFound("Unknown list.");
  return found;
}

function reminder(name: string, updatedAt: Date, document: string): Reminder {
  return { name, document, updatedAt, etag: `"${createHash("sha256").update(document).digest("hex").slice(0, 32)}"` };
}

const ownUid = (taskId: number) => `task-${taskId}@${calendarHost()}`;

function taskReminders(listId: number): Reminder[] {
  const db = getDb();
  const since = new Date(Date.now() - COMPLETED_DAYS * 86_400_000);
  const rows = db
    .select()
    .from(tasks)
    .where(and(eq(tasks.listId, listId), isNull(tasks.deletedAt), or(isNull(tasks.completedAt), gte(tasks.completedAt, since))))
    .orderBy(asc(tasks.sortOrder), asc(tasks.id))
    .all();
  const steps = Map.groupBy(
    db
      .select()
      .from(subtasks)
      .where(and(isNull(subtasks.deletedAt), inArray(subtasks.taskId, rows.map((row) => row.id))))
      .orderBy(asc(subtasks.sortOrder), asc(subtasks.id))
      .all(),
    (step) => step.taskId,
  );
  return rows.map((row) =>
    reminder(
      row.davName ?? String(row.id),
      row.updatedAt,
      buildTodo(
        { ...row, uid: row.davUid ?? ownUid(row.id), notes: withChecklist(row.notes, steps.get(row.id) ?? []), url: taskUrl(row) },
        calendarHost(),
      ),
    ),
  );
}

function habitReminders(): Reminder[] {
  const today = currentDay();
  // The same on every request, so the document only changes when the habit or its tick does.
  const at = dublinInstant(today, "12:00");
  return listHabits(today)
    .filter((habit) => habit.type === "check" && habit.onToday && !notNeededToday(habit))
    .map((habit) => {
      const name = `habit-${habit.id}-${today}`;
      const todo = {
        uid: `${name}@${calendarHost()}`,
        title: `${habit.emoji} ${habit.name}`.trim(),
        notes: "",
        priority: 0,
        dueDate: today,
        dueTime: null,
        completedAt: habit.doneToday ? at : null,
        createdAt: at,
        updatedAt: at,
        url: new URL(`/habits/${habit.id}`, env.appUrl).href,
      };
      return reminder(name, at, buildTodo(todo, calendarHost()));
    });
}

export function listReminders(key: string): Reminder[] {
  requireCollection(key);
  return key === HABITS ? habitReminders() : taskReminders(Number(key));
}

/** The list as it is now. What changed since the last look is written down, so it can be asked for later. */
export function syncState(key: string): SyncState {
  const db = getDb();
  return db.transaction(() => {
    const reminders = listReminders(key);
    const rows = db.select().from(davItems).where(eq(davItems.collection, key)).all();
    const known = new Map(rows.map((row) => [row.name, row.etag]));
    const now = new Map<string, string | null>(reminders.map(({ name, etag }) => [name, etag]));
    for (const [name, etag] of known) if (etag !== null && !now.has(name)) now.set(name, null);
    const changed = [...now].filter(([name, etag]) => (known.get(name) ?? null) !== etag);

    let seq = Math.max(0, ...rows.map((row) => row.seq));
    if (changed.length > 0) {
      seq = (db.select({ value: max(davItems.seq) }).from(davItems).get()?.value ?? 0) + 1;
      for (const [name, etag] of changed) {
        db.insert(davItems)
          .values({ collection: key, name, etag, seq })
          .onConflictDoUpdate({ target: [davItems.collection, davItems.name], set: { etag, seq } })
          .run();
      }
    }
    return { seq, reminders };
  });
}

/** What changed after the sync numbered `since` (0 for everything), or null if there was no such sync. */
export function changesSince(key: string, since: number): Changes | null {
  const { seq, reminders } = syncState(key);
  if (since > seq) return null;
  if (since === 0) return { seq, changed: reminders, gone: [] };
  const rows = getDb().select().from(davItems).where(eq(davItems.collection, key)).all().filter((row) => row.seq > since);
  const names = new Set(rows.map((row) => row.name));
  return {
    seq,
    changed: reminders.filter(({ name }) => names.has(name)),
    gone: rows.filter((row) => row.etag === null).map((row) => row.name),
  };
}

function stale(): ServiceError {
  return new ServiceError("conflict", "The reminder has changed since. Fetch it again.");
}

type Log = Pick<Activity, "action" | "entity" | "entityId" | "summary">;

function log(tokenId: number, entry: Log): void {
  recordActivity({ source: "caldav", tokenId, ...entry });
}

function logTask(tokenId: number, action: string, verb: string, task: { id: number; title: string }): void {
  log(tokenId, { action, entity: "task", entityId: task.id, summary: `${verb} task “${task.title}”` });
}

/** The headers a client sends to say which version its change is based on. */
export type Precondition = { ifMatch: string | null; ifNoneMatch: string | null };

/** Saves a reminder made, edited, ticked or moved here in Reminders. */
export function saveReminder(key: string, name: string, document: string, precondition: Precondition, tokenId: number): "created" | "updated" {
  const todo = readTodo(document);
  if (!todo) throw invalid("Only reminders can be saved here.");
  requireCollection(key);
  return getDb().transaction(() => {
    if (key === HABITS) return tickHabit(name, todo.completed, tokenId);
    return saveTask(Number(key), name, todo, precondition, tokenId);
  });
}

/** Only the tick counts: names and schedules of habits are changed in the app. */
function tickHabit(name: string, done: boolean, tokenId: number): "updated" {
  const [, id, date] = /^habit-(\d+)-(\d{4}-\d{2}-\d{2})$/.exec(name) ?? [];
  const today = currentDay();
  if (!id || !isValidDate(date)) throw new ServiceError("forbidden", "Habits are added in the app.");
  if (date > today || date < addDays(today, -LATE_HABIT_DAYS)) throw notFound("That day is over.");
  const habit = getHabit(Number(id), date);
  if (habit.type !== "check") throw notFound("That habit isn't ticked here any more.");
  if (habit.doneToday !== done) {
    setHabitLog(habit.id, date, done ? 1 : 0);
    log(tokenId, {
      action: done ? "tick" : "untick",
      entity: "habit",
      entityId: habit.id,
      summary: `${done ? "Ticked" : "Unticked"} habit “${habit.name}” for ${shortDate(date)}`,
    });
  }
  return "updated";
}

const isId = (name: string) => /^\d{1,15}$/.test(name);

/** The file name to remember for a task. Numbers are kept for tasks that go by their id. */
const ownName = (name: string) => (isId(name) ? null : name);

function taskByName(name: string): Task | undefined {
  return getDb()
    .select()
    .from(tasks)
    .where(isId(name) ? and(eq(tasks.id, Number(name)), isNull(tasks.davName)) : eq(tasks.davName, name))
    .get();
}

function taskByUid(uid: string | null): Task | undefined {
  if (!uid) return undefined;
  const id = Number(/^task-(\d{1,15})@/.exec(uid)?.[1]);
  return getDb()
    .select()
    .from(tasks)
    .where(uid === ownUid(id) ? eq(tasks.id, id) : eq(tasks.davUid, uid))
    .get();
}

function saveTask(listId: number, name: string, todo: ReadTodo, { ifMatch, ifNoneMatch }: Precondition, tokenId: number): "created" | "updated" {
  // Moving to another list sends the same UID to a new place, and undoing a delete sends it again.
  const task = taskByName(name) ?? taskByUid(todo.uid);
  if (!task) {
    if (ifMatch) throw stale();
    const added = createTask({ ...fields(todo, null), listId });
    getDb()
      .update(tasks)
      .set({ davName: ownName(name), davUid: todo.uid })
      .where(eq(tasks.id, added.id))
      .run();
    logTask(tokenId, "create", "Added", added);
    if (todo.completed) completeTask(added.id);
    return "created";
  }

  const here = task.deletedAt === null && task.listId === listId && (task.davName ?? String(task.id)) === name;
  if (here && ifNoneMatch === "*") throw stale();
  if (ifMatch && !isNewer(todo, task, ifMatch)) throw stale();

  if (task.deletedAt) {
    restoreTask(task.id);
    logTask(tokenId, "restore", "Restored", task);
  }
  if (!here) {
    getDb().update(tasks).set({ davName: ownName(name) }).where(eq(tasks.id, task.id)).run();
  }
  applyTodo(task, listId, todo, tokenId);
  return here ? "updated" : "created";
}

/** Last write wins: a change based on an older version only counts if it was made after the app's. */
function isNewer(todo: ReadTodo, task: Task, ifMatch: string): boolean {
  if (!task.deletedAt) {
    const current = listReminders(String(task.listId)).find(({ name }) => name === (task.davName ?? String(task.id)));
    if (ifMatch === "*" || ifMatch.split(",").some((etag) => etag.trim() === current?.etag)) return true;
  }
  // Reminders only knows whole seconds.
  const ours = Math.floor((task.deletedAt ?? task.updatedAt).getTime() / 1000);
  return todo.modifiedAt !== null && todo.modifiedAt.getTime() / 1000 >= ours;
}

/** A to-do's fields in the app's terms, cut to the app's limits: an error would only make Reminders try again. */
function fields(todo: ReadTodo, task: Task | null) {
  const alert = todo.alertMinutesBefore;
  const notes = task ? withoutChecklist(todo.notes) : todo.notes;
  return {
    title: todo.title.trim().slice(0, MAX_TITLE).trim() || UNTITLED,
    notes: notes.slice(0, MAX_NOTES),
    priority: todo.priority,
    dueDate: todo.dueDate,
    dueTime: todo.dueTime,
    // The app sends the notifications, so reminders go out without an alert. One that comes back with
    // an alert had it set in Reminders: take it over. Without one, the app's own choice stays.
    reminderOffsetMin:
      alert === null
        ? (task?.reminderOffsetMin ?? null)
        : REMINDER_OFFSETS.reduce((best, offset) => (Math.abs(offset - alert) < Math.abs(best - alert) ? offset : best)),
  };
}

function applyTodo(task: Task, listId: number, todo: ReadTodo, tokenId: number): void {
  const wanted = { ...fields(todo, task), listId };
  if (wanted.dueDate === null) wanted.reminderOffsetMin = null;
  const current = { ...task, notes: task.notes.replace(/\r\n/g, "\n") };
  const patch: TaskPatch = Object.fromEntries(
    Object.entries(wanted).filter(([field, value]) => value !== current[field as keyof typeof wanted]),
  );
  if (Object.keys(patch).length > 0) logTask(tokenId, "update", "Changed", updateTask(task.id, patch));
  if (todo.completed === (task.completedAt !== null)) return;
  if (todo.completed) logTask(tokenId, "complete", "Completed", completeTask(task.id).task);
  else logTask(tokenId, "reopen", "Reopened", reopenTask(task.id));
}

function requireListed(key: string, name: string): Task {
  if (key === HABITS) throw new ServiceError("forbidden", "Habits are changed in the app.");
  const task = taskByName(name);
  if (!task || task.deletedAt || task.listId !== Number(key)) throw notFound("Unknown reminder.");
  return task;
}

/** Soft delete, like everywhere else: the task can be restored for 30 days. */
export function removeReminder(key: string, name: string, tokenId: number): void {
  getDb().transaction(() => {
    const task = requireListed(key, name);
    logTask(tokenId, "delete", "Deleted", deleteTask(task.id));
  });
}

export function moveReminder(from: string, name: string, to: string, tokenId: number): void {
  if (to === HABITS) throw new ServiceError("forbidden", "Habits are added in the app.");
  requireCollection(to);
  getDb().transaction(() => {
    const task = requireListed(from, name);
    if (task.listId !== Number(to)) logTask(tokenId, "move", "Moved", updateTask(task.id, { listId: Number(to) }));
  });
}
