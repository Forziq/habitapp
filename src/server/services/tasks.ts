import { and, asc, count, desc, eq, gt, gte, isNotNull, isNull, lt, lte, max, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { lists, tasks, type Task } from "@/db/schema";
import { addDays } from "@/lib/day";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { inboxId, requireList } from "./lists";
import { currentDay } from "./settings";
import { REMINDER_OFFSETS, calendarDate, defined, id, idList, timeOfDay } from "./validation";

/** Deleted tasks stay in the database this long before they are removed for good. */
export const DELETED_TASK_TTL_MS = 30 * 86_400_000;
export const MAX_BULK_TASKS = 200;

export type TaskItem = {
  id: number;
  listId: number;
  listName: string;
  title: string;
  notes: string;
  priority: number;
  dueDate: string | null;
  dueTime: string | null;
  reminderOffsetMin: number | null;
  completed: boolean;
};

export type TaskView =
  | { kind: "inbox" }
  | { kind: "today" }
  | { kind: "upcoming" }
  | { kind: "list"; listId: number };

/** No defaults here, so a partial update never resets a field that was left out. */
export const taskFields = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(200),
  notes: z.string().max(2000),
  listId: id.describe("List to put the task in. New tasks go to the Inbox if this is left out."),
  priority: z.number().int().min(0).max(3).describe("0 none, 1 low, 2 medium, 3 high."),
  dueDate: calendarDate.nullable().describe("YYYY-MM-DD, or null for no due date."),
  dueTime: timeOfDay.nullable().describe("HH:MM in Dublin time, or null for an all-day task. Needs a due date."),
  reminderOffsetMin: z
    .number()
    .refine((n) => (REMINDER_OFFSETS as readonly number[]).includes(n), "Invalid reminder.")
    .nullable()
    .describe(
      "Reminder in minutes before the due time (09:00 for all-day tasks): 0, 15, 60 or 1440. null for none. Needs a due date.",
    ),
});
export const taskCreateInput = taskFields.partial().required({ title: true });
export const taskUpdateInput = taskFields.partial();

export type TaskInput = z.input<typeof taskCreateInput>;
export type TaskPatch = z.input<typeof taskUpdateInput>;
type TaskValues = z.output<typeof taskFields>;

export type TaskFilter = {
  status?: "open" | "completed" | "all";
  listId?: number;
  dueFrom?: string;
  dueTo?: string;
  search?: string;
  limit?: number;
};

const notDeleted = isNull(tasks.deletedAt);
const isOpen = and(notDeleted, isNull(tasks.completedAt));
const isCompleted = and(notDeleted, isNotNull(tasks.completedAt));

const byDue = [
  asc(tasks.dueDate),
  sql`${tasks.dueTime} IS NULL`,
  asc(tasks.dueTime),
  desc(tasks.priority),
  asc(tasks.id),
];

const taskColumns = {
  id: tasks.id,
  listId: tasks.listId,
  listName: lists.name,
  title: tasks.title,
  notes: tasks.notes,
  priority: tasks.priority,
  dueDate: tasks.dueDate,
  dueTime: tasks.dueTime,
  reminderOffsetMin: tasks.reminderOffsetMin,
  completedAt: tasks.completedAt,
};

type TaskRow = { completedAt: Date | null } & Omit<TaskItem, "completed">;

function toItem({ completedAt, ...rest }: TaskRow): TaskItem {
  return { ...rest, completed: completedAt !== null };
}

function selectTasks() {
  return getDb().select(taskColumns).from(tasks).innerJoin(lists, eq(lists.id, tasks.listId));
}

function requireTask(taskId: number): Task {
  const row = getDb().select().from(tasks).where(and(eq(tasks.id, taskId), notDeleted)).get();
  if (!row) throw notFound("Unknown task.");
  return row;
}

function getTask(taskId: number): TaskItem {
  return toItem(selectTasks().where(eq(tasks.id, taskId)).get()!);
}

/** A due time or reminder only makes sense with a due date; clearing the date clears them. */
function checkDue<T extends Pick<TaskValues, "dueDate" | "dueTime" | "reminderOffsetMin">>(
  merged: T,
  given: TaskPatch,
): T {
  if (merged.dueDate !== null) return merged;
  if (given.dueTime != null || given.reminderOffsetMin != null) {
    throw invalid("A due time or reminder needs a due date.");
  }
  return { ...merged, dueTime: null, reminderOffsetMin: null };
}

function purgeDeletedTasks(): void {
  getDb()
    .delete(tasks)
    .where(lt(tasks.deletedAt, new Date(Date.now() - DELETED_TASK_TTL_MS)))
    .run();
}

export function listTasks(filter: TaskFilter = {}): TaskItem[] {
  const { status = "open", listId, dueFrom, dueTo, search, limit = 100 } = filter;
  if (listId !== undefined) requireList(listId);
  const conditions: (SQL | undefined)[] = [
    status === "open" ? isOpen : status === "completed" ? isCompleted : notDeleted,
    listId === undefined ? undefined : eq(tasks.listId, listId),
    dueFrom === undefined ? undefined : gte(tasks.dueDate, dueFrom),
    dueTo === undefined ? undefined : lte(tasks.dueDate, dueTo),
    search ? sql`instr(lower(${tasks.title} || char(10) || ${tasks.notes}), lower(${search})) > 0` : undefined,
  ];
  return selectTasks()
    .where(and(...conditions))
    .orderBy(sql`${tasks.dueDate} IS NULL`, ...byDue)
    .limit(limit)
    .all()
    .map(toItem);
}

/** Open tasks due today or earlier, earliest first. */
export function tasksDueBy(today: string): TaskItem[] {
  return selectTasks().where(and(isOpen, lte(tasks.dueDate, today))).orderBy(...byDue).all().map(toItem);
}

export function countUpcoming(today: string): number {
  return getDb().select({ value: count() }).from(tasks).where(and(isOpen, gt(tasks.dueDate, today))).get()!.value;
}

/** One of the Tasks screens, or null if the list doesn't exist. */
export function taskView(view: TaskView, today: string): { title: string; tasks: TaskItem[]; completed: TaskItem[] } | null {
  if (view.kind === "today") return { title: "Today", tasks: tasksDueBy(today), completed: [] };
  if (view.kind === "upcoming") {
    const upcoming = selectTasks().where(and(isOpen, gt(tasks.dueDate, today))).orderBy(...byDue).all();
    return { title: "Upcoming", tasks: upcoming.map(toItem), completed: [] };
  }
  const listId = view.kind === "inbox" ? inboxId() : view.listId;
  const list = getDb().select().from(lists).where(eq(lists.id, listId)).get();
  if (!list) return null;
  const inList = eq(tasks.listId, listId);
  return {
    title: list.name,
    tasks: selectTasks()
      .where(and(isOpen, inList))
      .orderBy(asc(tasks.sortOrder), asc(tasks.id))
      .all()
      .map(toItem),
    completed: selectTasks()
      .where(and(isCompleted, inList))
      .orderBy(desc(tasks.completedAt))
      .limit(50)
      .all()
      .map(toItem),
  };
}

export function createTask(input: TaskInput): TaskItem {
  const given = defined(parseInput(taskCreateInput, input));
  const values = checkDue(
    {
      notes: "",
      priority: 0,
      dueDate: null,
      dueTime: null,
      reminderOffsetMin: null,
      ...given,
      listId: given.listId ?? inboxId(),
    },
    given,
  );
  requireList(values.listId);

  const db = getDb();
  const last =
    db.select({ value: max(tasks.sortOrder) }).from(tasks).where(eq(tasks.listId, values.listId)).get()?.value ?? -1;
  const row = db
    .insert(tasks)
    .values({ ...values, sortOrder: last + 1 })
    .returning({ id: tasks.id })
    .get();
  return getTask(row.id);
}

/** Adds every task or, if one is invalid, none of them. */
export function createTasks(inputs: TaskInput[]): TaskItem[] {
  if (inputs.length > MAX_BULK_TASKS) throw invalid(`Add at most ${MAX_BULK_TASKS} tasks at once.`);
  return getDb().transaction(() =>
    inputs.map((input, index) => {
      try {
        return createTask(input);
      } catch (error) {
        if (error instanceof ServiceError) throw new ServiceError(error.code, `Task ${index + 1}: ${error.message}`);
        throw error;
      }
    }),
  );
}

/** Changes the given fields and leaves the others as they are. */
export function updateTask(taskId: number, patch: TaskPatch): TaskItem {
  const changes = defined(parseInput(taskUpdateInput, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const { title, notes, listId, priority, dueDate, dueTime, reminderOffsetMin } = requireTask(taskId);
  const values = checkDue(
    { title, notes, listId, priority, dueDate, dueTime, reminderOffsetMin, ...changes },
    changes,
  );
  requireList(values.listId);
  getDb()
    .update(tasks)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(tasks.id, taskId))
    .run();
  return getTask(taskId);
}

export function setTaskCompleted(taskId: number, completed: boolean): TaskItem {
  const { completedAt } = requireTask(taskId);
  const now = new Date();
  getDb()
    .update(tasks)
    .set({ completedAt: completed ? (completedAt ?? now) : null, updatedAt: now })
    .where(eq(tasks.id, taskId))
    .run();
  return getTask(taskId);
}

/** Moves the task to tomorrow (the app day after today), keeping its time and reminder. */
export function snoozeTask(taskId: number): void {
  getDb()
    .update(tasks)
    .set({ dueDate: addDays(currentDay(), 1), updatedAt: new Date() })
    .where(and(eq(tasks.id, taskId), isOpen))
    .run();
}

/** ids: the list's open tasks in their new order. Tasks from other lists are ignored. */
export function reorderTasks(listId: number, ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((taskId, index) => {
      tx.update(tasks)
        .set({ sortOrder: index })
        .where(and(eq(tasks.id, taskId), eq(tasks.listId, listId)))
        .run();
    });
  });
}

/** Soft delete: the task disappears everywhere but can be restored until it is purged. */
export function deleteTask(taskId: number): TaskItem {
  purgeDeletedTasks();
  requireTask(taskId);
  const item = getTask(taskId);
  getDb().update(tasks).set({ deletedAt: new Date() }).where(eq(tasks.id, taskId)).run();
  return item;
}

export function restoreTask(taskId: number): void {
  const result = getDb().update(tasks).set({ deletedAt: null }).where(eq(tasks.id, taskId)).run();
  if (result.changes === 0) throw notFound("Too late to undo.");
}
