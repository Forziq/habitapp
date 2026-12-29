import { and, asc, desc, eq, max, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { lists, taskSeries, tasks } from "@/db/schema";
import { invalid, notFound, parseInput } from "./errors";
import { idList } from "./validation";

export type ListItem = { id: number; name: string; isInbox: boolean; openCount: number };

export const listName = z.string().trim().min(1, "Give the list a name.").max(40);

export function inboxId(): number {
  return getDb().select({ id: lists.id }).from(lists).where(eq(lists.isInbox, true)).get()!.id;
}

/** The list's name, or an error if there is no such list. */
export function requireList(listId: number): { id: number; name: string } {
  const list = getDb().select({ id: lists.id, name: lists.name }).from(lists).where(eq(lists.id, listId)).get();
  if (!list) throw notFound("Unknown list.");
  return list;
}

export function listLists(): ListItem[] {
  return getDb()
    .select({
      id: lists.id,
      name: lists.name,
      isInbox: lists.isInbox,
      // Columns are written out in full: Drizzle drops table names in single-table
      // selects, so "id" here would resolve to tasks.id inside the subquery.
      openCount: sql<number>`(SELECT COUNT(*) FROM tasks t WHERE t.list_id = lists.id AND t.completed_at IS NULL AND t.deleted_at IS NULL)`,
    })
    .from(lists)
    .orderBy(desc(lists.isInbox), asc(lists.sortOrder), asc(lists.id))
    .all();
}

export function createList(name: string): { id: number } {
  const value = parseInput(listName, name);
  const db = getDb();
  const last = db.select({ value: max(lists.sortOrder) }).from(lists).get()?.value ?? 0;
  return db
    .insert(lists)
    .values({ name: value, sortOrder: last + 1 })
    .returning({ id: lists.id })
    .get();
}

export function renameList(listId: number, name: string): void {
  const value = parseInput(listName, name);
  getDb()
    .update(lists)
    .set({ name: value })
    .where(and(eq(lists.id, listId), eq(lists.isInbox, false)))
    .run();
}

/** For Claude: a new list, or a new name for the one with this id. Two lists never share a name. */
export function saveList({ id: listId, name }: { id?: number; name: string }): ListItem {
  const all = listLists();
  const before = listId === undefined ? undefined : all.find((list) => list.id === listId);
  if (listId !== undefined && !before) throw notFound("Unknown list.");
  if (before?.isInbox) throw invalid("The Inbox keeps its name.");
  const twin = all.find((list) => list.id !== listId && list.name.toLowerCase() === name.toLowerCase());
  if (twin) throw invalid(`There's a list called ${twin.name} already (${twin.id}).`);
  if (before) renameList(before.id, name);
  const saved = before?.id ?? createList(name).id;
  return listLists().find((list) => list.id === saved)!;
}

/** ids: the user lists in their new order (the Inbox always stays first). */
export function reorderLists(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((listId, index) => {
      tx.update(lists)
        .set({ sortOrder: index + 1 })
        .where(and(eq(lists.id, listId), eq(lists.isInbox, false)))
        .run();
    });
  });
}

/** Deletes a list; its tasks move to the Inbox. */
export function deleteList(listId: number): void {
  const inbox = inboxId();
  if (listId === inbox) throw invalid("The Inbox can't be deleted.");
  getDb().transaction((tx) => {
    tx.update(tasks).set({ listId: inbox }).where(eq(tasks.listId, listId)).run();
    tx.update(taskSeries).set({ listId: inbox }).where(eq(taskSeries.listId, listId)).run();
    tx.delete(lists).where(eq(lists.id, listId)).run();
  });
}
