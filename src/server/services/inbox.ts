// Captured notes (§2). They wait in the Inbox until sorted by hand or by Claude (sort_inbox).
import { and, asc, count, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { inboxItems, type InboxItem } from "@/db/schema";
import { CAPTURE_MAX_LENGTH, INBOX_DESTINATIONS, type InboxDestination } from "@/lib/capture";
import type { BrainKind } from "@/lib/brain";
import { imageLinks, isMediaKey, type ImageLinks } from "@/server/media-links";
import { dismissOpenJobs, targetsWithOpenJob } from "./ai-queue-rows";
import { addFromCapture } from "./brain";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { addNoteTo } from "./people";
import { MAX_TITLE, createTask, quickAddTask, taskFields, type TaskItem } from "./tasks";

export type InboxItemView = {
  id: number;
  text: string;
  createdAt: string;
  sortedTo: InboxDestination | null;
  /** The task it became. */
  taskId: number | null;
  /** Who it is about. */
  personId: number | null;
  /** A sort is queued for Claude. */
  queued: boolean;
  /** Its photo: signed links, valid for about 10 minutes. */
  photo: ({ key: string } & ImageLinks) | null;
};

export const captureText = z
  .string()
  .trim()
  .min(1, "Write something to capture.")
  .max(CAPTURE_MAX_LENGTH, `Keep it under ${CAPTURE_MAX_LENGTH} characters.`);

export const inboxDestination = z.enum(INBOX_DESTINATIONS);

/** What the task should look like when an item becomes one. Left out, it's read from the note. */
export const taskFromItem = taskFields.pick({ title: true, listId: true, dueDate: true, dueTime: true, priority: true }).partial().strict();
export type TaskFromItem = z.input<typeof taskFromItem>;

function toViews(rows: InboxItem[]): InboxItemView[] {
  const queued = targetsWithOpenJob("sort_inbox", "inbox_items", rows.map((row) => row.id));
  return rows.map(({ id, text, createdAt, sortedTo, taskId, personId, photoKey }) => ({
    id,
    text,
    createdAt: createdAt.toISOString(),
    sortedTo,
    taskId,
    personId,
    queued: queued.has(id),
    photo: photoKey ? { key: photoKey, ...imageLinks(photoKey) } : null,
  }));
}

function requireItem(itemId: number): InboxItem {
  const row = getDb().select().from(inboxItems).where(eq(inboxItems.id, itemId)).get();
  if (!row || row.sortedTo === "deleted") throw notFound("Unknown inbox item.");
  return row;
}

/** The words of a photo captured without any. */
const PHOTO_ONLY = "Photo";

/** photoKey: a photo uploaded for this capture. A photo needs no words. */
export function addCapture(text: string, photoKey: string | null = null): InboxItemView {
  if (photoKey !== null && (!isMediaKey(photoKey) || !photoKey.startsWith("capture/"))) throw invalid("Unknown photo.");
  const value = photoKey && !text.trim() ? PHOTO_ONLY : parseInput(captureText, text);
  const row = getDb().insert(inboxItems).values({ text: value, photoKey }).returning().get();
  return toViews([row])[0];
}

/** Waiting to be sorted, newest first. */
export function listInbox(limit = 200): InboxItemView[] {
  return toViews(getDb().select().from(inboxItems).where(isNull(inboxItems.sortedAt)).orderBy(desc(inboxItems.id)).limit(limit).all());
}

/** Sorted to the trading journal, newest first. */
export function listKept(limit = 50): InboxItemView[] {
  return toViews(getDb().select().from(inboxItems).where(eq(inboxItems.sortedTo, "trade_note")).orderBy(desc(inboxItems.sortedAt)).limit(limit).all());
}

export function inboxCount(): number {
  return getDb().select({ n: count() }).from(inboxItems).where(isNull(inboxItems.sortedAt)).get()!.n;
}

/** When the note that has waited longest was captured. */
export function oldestInboxItem(): string | null {
  const row = getDb().select({ createdAt: inboxItems.createdAt }).from(inboxItems).where(isNull(inboxItems.sortedAt)).orderBy(asc(inboxItems.id)).limit(1).get();
  return row ? row.createdAt.toISOString() : null;
}

export function getInboxItem(itemId: number): InboxItemView {
  return toViews([requireItem(itemId)])[0];
}

/** A one-line note may say when ("call GP fri 3pm"); a longer one keeps its first line as the title. */
function taskFromText(text: string, given: TaskFromItem): TaskItem {
  if (Object.keys(given).length > 0) return createTask({ title: given.title ?? titleFrom(text), notes: noteFrom(text, given.title), ...given });
  const oneLine = !text.includes("\n") && text.length <= MAX_TITLE;
  if (oneLine) {
    try {
      return quickAddTask(text);
    } catch (error) {
      // Only a date, say: keep the words as the title.
      if (!(error instanceof ServiceError)) throw error;
    }
  }
  return createTask({ title: titleFrom(text), notes: noteFrom(text) });
}

function titleFrom(text: string): string {
  const firstLine = text.split("\n")[0].trim();
  return firstLine.length <= MAX_TITLE ? firstLine : `${firstLine.slice(0, MAX_TITLE - 1).trimEnd()}…`;
}

/** The whole note goes in the task's notes when the title doesn't hold all of it. */
function noteFrom(text: string, title?: string): string | undefined {
  return (title ?? titleFrom(text)) === text ? undefined : text;
}

export type SortResult = { item: InboxItemView; task: TaskItem | null };

/**
 * Sorts an item: to a task (made from the note), a trade note (kept), Brain (an idea unless brainKind says otherwise),
 * a person (a fact or a note about them), or deleted (hidden, can be undone). by: who sorted it, so a queued sort is closed the right way.
 */
export function sortInboxItem(itemId: number, destination: InboxDestination, task: TaskFromItem = {}, by: "hand" | "queue" = "hand", personId?: number, brainKind?: BrainKind): SortResult {
  const to = parseInput(inboxDestination, destination);
  const given = parseInput(taskFromItem, task);
  if (to !== "task" && Object.keys(given).length > 0) throw invalid("Task fields only go with destination task.");
  if (to === "person" && personId === undefined) throw invalid("Say who it's about.");
  if (to !== "person" && personId !== undefined) throw invalid("personId only goes with destination person.");
  if (to !== "brain" && brainKind !== undefined) throw invalid("brainKind only goes with destination brain.");
  return getDb().transaction((tx) => {
    const row = requireItem(itemId);
    if (row.sortedAt) throw new ServiceError("conflict", "That item has been sorted already.");
    const made = to === "task" ? taskFromText(row.text, given) : null;
    if (personId !== undefined && !(row.photoKey && row.text === PHOTO_ONLY)) addNoteTo(personId, row.text);
    if (to === "brain") addFromCapture(itemId, row.text, brainKind ?? "idea");
    tx.update(inboxItems)
      .set({ sortedAt: new Date(), sortedTo: to, taskId: made?.id ?? null, personId: personId ?? null })
      .where(eq(inboxItems.id, itemId))
      .run();
    if (by === "hand") dismissOpenJobs("inbox_items", itemId, "Sorted by hand.");
    const sorted = tx.select().from(inboxItems).where(eq(inboxItems.id, itemId)).get()!;
    return { item: toViews([sorted])[0], task: made };
  });
}

/** Undo for Delete: the item goes back to the Inbox. */
export function restoreInboxItem(itemId: number): void {
  const result = getDb()
    .update(inboxItems)
    .set({ sortedAt: null, sortedTo: null })
    .where(and(eq(inboxItems.id, itemId), eq(inboxItems.sortedTo, "deleted")))
    .run();
  if (result.changes === 0) throw notFound("Too late to undo.");
}

/** Unsorted and still there, for queueing. */
export function isUnsorted(itemId: number): boolean {
  const row = getDb().select({ sortedAt: inboxItems.sortedAt }).from(inboxItems).where(eq(inboxItems.id, itemId)).get();
  return row !== undefined && row.sortedAt === null;
}
