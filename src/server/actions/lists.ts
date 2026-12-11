"use server";

import { revalidatePath } from "next/cache";
import { and, eq, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { lists, tasks } from "@/db/schema";
import { getAppContext, inboxId } from "@/server/queries";
import { fail, type ActionResult } from "./result";
import { idList } from "./validation";

const listName = z.string().trim().min(1, "Give the list a name.").max(40);

function done(): void {
  revalidatePath("/", "layout");
}

export async function createList(name: string): Promise<ActionResult<{ id: number }>> {
  await getAppContext();
  const parsed = listName.safeParse(name);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const db = getDb();
  const last = db.select({ value: max(lists.sortOrder) }).from(lists).get()?.value ?? 0;
  const row = db
    .insert(lists)
    .values({ name: parsed.data, sortOrder: last + 1 })
    .returning({ id: lists.id })
    .get();
  done();
  return { ok: true, data: { id: row.id } };
}

export async function renameList(listId: number, name: string): Promise<ActionResult> {
  await getAppContext();
  const parsed = listName.safeParse(name);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  getDb()
    .update(lists)
    .set({ name: parsed.data })
    .where(and(eq(lists.id, listId), eq(lists.isInbox, false)))
    .run();
  done();
  return { ok: true };
}

/** ids: the user lists in their new order (the Inbox always stays first). */
export async function reorderLists(ids: number[]): Promise<ActionResult> {
  await getAppContext();
  const parsed = idList.safeParse(ids);
  if (!parsed.success) return fail("Invalid order.");
  getDb().transaction((tx) => {
    parsed.data.forEach((listId, index) => {
      tx.update(lists)
        .set({ sortOrder: index + 1 })
        .where(and(eq(lists.id, listId), eq(lists.isInbox, false)))
        .run();
    });
  });
  done();
  return { ok: true };
}

/** Deletes a list; its tasks move to the Inbox. */
export async function deleteList(listId: number): Promise<ActionResult> {
  await getAppContext();
  const inbox = inboxId();
  if (listId === inbox) return fail("The Inbox can't be deleted.");
  getDb().transaction((tx) => {
    tx.update(tasks).set({ listId: inbox }).where(eq(tasks.listId, listId)).run();
    tx.delete(lists).where(eq(lists.id, listId)).run();
  });
  done();
  return { ok: true };
}
