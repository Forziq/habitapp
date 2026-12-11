"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { lists, tasks } from "@/db/schema";
import { getAppContext, inboxId, purgeDeletedTasks } from "@/server/queries";
import { fail, type ActionResult } from "./result";
import { addDays } from "@/lib/day";
import { REMINDER_OFFSETS, calendarDate, id, idList, timeOfDay } from "./validation";

const taskFields = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(200),
  notes: z.string().max(2000),
  listId: id,
  priority: z.number().int().min(0).max(3),
  dueDate: calendarDate.nullable(),
  dueTime: timeOfDay.nullable(),
  reminderOffsetMin: z
    .number()
    .refine((n) => (REMINDER_OFFSETS as readonly number[]).includes(n), "Invalid reminder.")
    .nullable(),
});

export type TaskInput = Partial<z.input<typeof taskFields>> & { title: string };

/** A due time or reminder only makes sense with a due date. */
function normalise<T extends Partial<z.output<typeof taskFields>>>(t: T): T {
  if (t.dueDate === null) return { ...t, dueTime: null, reminderOffsetMin: null };
  return t;
}

function listExists(listId: number): boolean {
  return !!getDb().select({ id: lists.id }).from(lists).where(eq(lists.id, listId)).get();
}

function done(): void {
  revalidatePath("/", "layout");
}

export async function createTask(input: TaskInput): Promise<ActionResult<{ id: number }>> {
  await getAppContext();
  const parsed = taskFields
    .partial()
    .required({ title: true })
    .safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);

  const values = normalise({
    notes: "",
    priority: 0,
    dueDate: null,
    dueTime: null,
    reminderOffsetMin: null,
    ...parsed.data,
    listId: parsed.data.listId ?? inboxId(),
  });
  if (!listExists(values.listId)) return fail("Unknown list.");

  const db = getDb();
  const last =
    db.select({ value: max(tasks.sortOrder) }).from(tasks).where(eq(tasks.listId, values.listId)).get()
      ?.value ?? -1;
  const row = db
    .insert(tasks)
    .values({ ...values, sortOrder: last + 1 })
    .returning({ id: tasks.id })
    .get();
  done();
  return { ok: true, data: { id: row.id } };
}

export async function updateTask(
  taskId: number,
  input: Partial<z.input<typeof taskFields>>,
): Promise<ActionResult> {
  await getAppContext();
  const parsed = taskFields.partial().safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const values = normalise(parsed.data);
  if (values.listId !== undefined && !listExists(values.listId)) return fail("Unknown list.");

  getDb()
    .update(tasks)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt)))
    .run();
  done();
  return { ok: true };
}

export async function setTaskCompleted(taskId: number, completed: boolean): Promise<ActionResult> {
  await getAppContext();
  const now = new Date();
  getDb()
    .update(tasks)
    .set({ completedAt: completed ? now : null, updatedAt: now })
    .where(eq(tasks.id, taskId))
    .run();
  done();
  return { ok: true };
}

/** Moves the task to tomorrow (the app day after today), keeping its time and reminder. */
export async function snoozeTask(taskId: number): Promise<ActionResult> {
  const { today } = await getAppContext();
  getDb()
    .update(tasks)
    .set({ dueDate: addDays(today, 1), updatedAt: new Date() })
    .where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt), isNull(tasks.completedAt)))
    .run();
  done();
  return { ok: true };
}

/** ids: the list's open tasks in their new order. Tasks from other lists are ignored. */
export async function reorderTasks(listId: number, ids: number[]): Promise<ActionResult> {
  await getAppContext();
  const parsedList = id.safeParse(listId);
  const parsed = idList.safeParse(ids);
  if (!parsedList.success || !parsed.success) return fail("Invalid order.");
  getDb().transaction((tx) => {
    parsed.data.forEach((taskId, index) => {
      tx.update(tasks)
        .set({ sortOrder: index })
        .where(and(eq(tasks.id, taskId), eq(tasks.listId, parsedList.data)))
        .run();
    });
  });
  done();
  return { ok: true };
}

/** Soft delete. The client offers Undo for 5 s; the row is purged after 30 s. */
export async function deleteTask(taskId: number): Promise<ActionResult> {
  await getAppContext();
  purgeDeletedTasks();
  getDb().update(tasks).set({ deletedAt: new Date() }).where(eq(tasks.id, taskId)).run();
  done();
  return { ok: true };
}

export async function restoreTask(taskId: number): Promise<ActionResult> {
  await getAppContext();
  const result = getDb()
    .update(tasks)
    .set({ deletedAt: null })
    .where(eq(tasks.id, taskId))
    .run();
  if (result.changes === 0) return fail("Too late to undo.");
  done();
  return { ok: true };
}
