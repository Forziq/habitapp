// When a due task gets a later date. The reviews read it: what was carried over, and what keeps being put off.
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, lte, max, or } from "drizzle-orm";
import { getDb } from "@/db/client";
import { lists, taskMoves, tasks } from "@/db/schema";

/** Records a new due date if the task was due and now is later. Going straight back to the old date takes the record away. */
export function noteMove(taskId: number, before: string | null, after: string | null, today: string): void {
  if (before === null || after === null || before === after) return;
  const db = getDb();
  if (after > before) {
    if (before <= today) db.insert(taskMoves).values({ taskId, fromDate: before, toDate: after, at: new Date() }).run();
    return;
  }
  const last = db.select().from(taskMoves).where(eq(taskMoves.taskId, taskId)).orderBy(desc(taskMoves.id)).limit(1).get();
  if (last && last.fromDate === after && last.toDate === before) db.delete(taskMoves).where(eq(taskMoves.id, last.id)).run();
}

export type TaskRef = { id: number; title: string; listName: string; dueDate: string | null };

const columns = { id: tasks.id, title: tasks.title, listName: lists.name, dueDate: tasks.dueDate };

/** Tasks that were due by `lastDay` and still open at `end`, with the date they had then. The longest overdue first. */
export function overdueAt(end: Date, lastDay: string): TaskRef[] {
  const db = getDb();
  // A task moved since then was due on the date it was first moved from.
  const since = new Map<number, string>();
  for (const move of db.select().from(taskMoves).where(gte(taskMoves.at, end)).orderBy(asc(taskMoves.id)).all()) {
    if (!since.has(move.taskId)) since.set(move.taskId, move.fromDate);
  }
  return db
    .select(columns)
    .from(tasks)
    .innerJoin(lists, eq(lists.id, tasks.listId))
    .where(and(isNull(tasks.deletedAt), lt(tasks.createdAt, end), or(isNull(tasks.completedAt), gte(tasks.completedAt, end)), or(lte(tasks.dueDate, lastDay), inArray(tasks.id, [...since.keys()]))))
    .all()
    .map((task) => ({ ...task, dueDate: since.get(task.id) ?? task.dueDate }))
    .filter((task) => task.dueDate !== null && task.dueDate <= lastDay)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || a.id - b.id);
}

/** Tasks that were due by `to` and were moved past it between two moments. */
export function carriedOver(to: string, start: Date, end: Date): TaskRef[] {
  return getDb()
    .selectDistinct(columns)
    .from(taskMoves)
    .innerJoin(tasks, eq(tasks.id, taskMoves.taskId))
    .innerJoin(lists, eq(lists.id, tasks.listId))
    .where(and(isNull(tasks.deletedAt), gte(taskMoves.at, start), lt(taskMoves.at, end), lte(taskMoves.fromDate, to), gt(taskMoves.toDate, to)))
    .orderBy(asc(tasks.id))
    .all();
}

/** Open tasks and how often they had been put off by `end`, if that also happened since `start`. */
export function timesPutOff(start: Date, end: Date): { id: number; title: string; times: number }[] {
  return getDb()
    .select({ id: tasks.id, title: tasks.title, times: count(), last: max(taskMoves.at) })
    .from(taskMoves)
    .innerJoin(tasks, eq(tasks.id, taskMoves.taskId))
    .where(and(isNull(tasks.deletedAt), isNull(tasks.completedAt), lt(taskMoves.at, end)))
    .groupBy(tasks.id)
    .all()
    .filter(({ last }) => last !== null && last >= start)
    .map(({ id, title, times }) => ({ id, title, times }));
}
