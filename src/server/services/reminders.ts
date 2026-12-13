import { createHash } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { tasks } from "@/db/schema";
import { buildTodo, readTodo } from "@/lib/vtodo";
import { calendarHost } from "@/server/calendar";
import { recordActivity } from "./activity";
import { invalid, notFound } from "./errors";
import { inboxId, requireList } from "./lists";
import { completeTask, reopenTask } from "./tasks";

/** A task as Apple Reminders sees it. The etag changes whenever the document does. */
export type Reminder = { taskId: number; document: string; etag: string; updatedAt: Date };
export type ReminderList = { id: number; name: string; /** Changes whenever anything in the list does. */ ctag: string };

const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);

/** Only the Inbox for now. */
export function reminderList(): ReminderList {
  const { id, name } = requireList(inboxId());
  return { id, name, ctag: hash([name, ...listReminders().map((reminder) => reminder.etag)].join()) };
}

export function listReminders(): Reminder[] {
  return getDb()
    .select()
    .from(tasks)
    .where(and(eq(tasks.listId, inboxId()), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.id))
    .all()
    .map((task) => {
      const document = buildTodo(task, calendarHost());
      return { taskId: task.id, document, etag: `"${hash(document)}"`, updatedAt: task.updatedAt };
    });
}

export function findReminder(taskId: number): Reminder | null {
  return listReminders().find((reminder) => reminder.taskId === taskId) ?? null;
}

/** Takes over a tick made or removed in Reminders. Anything else in the document is ignored for now. */
export function saveReminder(taskId: number, document: string, tokenId: number): void {
  const todo = readTodo(document);
  if (!todo) throw invalid("Only reminders can be saved here.");
  getDb().transaction(() => {
    const task = getDb().select().from(tasks).where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt))).get();
    if (!task) throw notFound("Unknown task.");
    if (todo.completed === (task.completedAt !== null)) return;
    if (todo.completed) completeTask(taskId);
    else reopenTask(taskId);
    recordActivity({
      source: "caldav",
      tokenId,
      action: todo.completed ? "complete" : "reopen",
      entity: "task",
      entityId: taskId,
      summary: `${todo.completed ? "Completed" : "Reopened"} task “${task.title}”`,
    });
  });
}
