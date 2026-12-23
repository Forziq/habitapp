// Screenshots of Egor's banking app (§9). Each one is queued for Claude, who sends back the payments
// it shows. The image is deleted once they're written down, or when Egor deletes it himself.
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, moneyShots, type MoneyShot } from "@/db/schema";
import { dayLabel, instantParts } from "@/lib/dates";
import { addDays } from "@/lib/day";
import type { CategoryItem } from "@/lib/money";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { dismissOpenJobs, queueJobRow, targetsWithOpenJob } from "./ai-queue-rows";
import { notFound, ServiceError } from "./errors";
import { createNamedEntry, entriesBetween, entryLine, moneyListItems, namedEntryInput, usualListId } from "./money";
import { categoryItems } from "./money-categories";
import { currentDayEndHour } from "./settings";
import { calendarDate } from "./validation";

/** A screenshot with what Claude needs to read it. */
export type MoneyShotView = {
  id: number;
  /** The calendar day and time it was added, which "Today" in the screenshot goes by. */
  addedOn: string;
  addedAt: string;
  /** Payments before this time belong to the day before. */
  dayEndsAt: string;
  /** null once it has been read: the image is deleted then. */
  photo: ({ key: string } & ImageLinks) | null;
  lists: string[];
  /** The list an entry goes in unless another one clearly fits. */
  usualList: string;
  /** What an expense can be for. */
  categories: Pick<CategoryItem, "key" | "name" | "help">[];
  /** What is written down already around that day, so nothing goes in twice. */
  recorded: string[];
};

/** A screenshot on the Money page. */
export type WaitingShot = {
  id: number;
  /** "Today", "Yesterday" or "Fri 11 Dec", and HH:MM. */
  day: string;
  time: string;
  thumb: string;
  queued: boolean;
  /** Why Claude left it. */
  problem: string | null;
};

export const MAX_SHOT_ENTRIES = 60;
const RECORDED_DAYS = 14;

/** One payment read off a screenshot. The day has to be said: the job may be done days later. */
export const shotEntry = namedEntryInput.extend({ date: calendarDate.describe("The day it belongs to. Not in the future.") });

const added = (row: MoneyShot) => instantParts(row.createdAt.toISOString());

function requireRow(shotId: number): MoneyShot {
  const row = getDb().select().from(moneyShots).where(eq(moneyShots.id, shotId)).get();
  if (!row) throw notFound("Unknown screenshot.");
  return row;
}

/** Keeps an uploaded screenshot and queues it for Claude. */
export function addMoneyShot(photoKey: string): { id: number } {
  return getDb().transaction((tx) => {
    const shot = tx.insert(moneyShots).values({ photoKey, createdAt: new Date() }).returning({ id: moneyShots.id }).get();
    queueJobRow("read_money", "money_shots", shot.id);
    return shot;
  });
}

export function isWaitingShot(shotId: number): boolean {
  return !!getDb().select({ id: moneyShots.id }).from(moneyShots).where(and(eq(moneyShots.id, shotId), isNull(moneyShots.closedAt))).get();
}

export function getMoneyShot(shotId: number): MoneyShotView {
  const row = requireRow(shotId);
  const { date: addedOn, time: addedAt } = added(row);
  const lists = moneyListItems();
  const usual = usualListId();
  return {
    id: row.id,
    addedOn,
    addedAt,
    dayEndsAt: `${String(currentDayEndHour()).padStart(2, "0")}:00`,
    photo: row.photoKey && !row.closedAt ? { key: row.photoKey, ...imageLinks(row.photoKey) } : null,
    lists: lists.map((list) => list.name),
    usualList: lists.find((list) => list.id === usual)!.name,
    categories: categoryItems().map(({ key, name, help }) => ({ key, name, help })),
    recorded: entriesBetween({ from: addDays(addedOn, -RECORDED_DAYS), to: addedOn }).map(entryLine),
  };
}

/** When each was added, for the queue's rows. */
export function shotDays(ids: number[]): Map<number, string> {
  if (ids.length === 0) return new Map();
  return new Map(getDb().select().from(moneyShots).where(inArray(moneyShots.id, ids)).all().map((row) => [row.id, added(row).date]));
}

/** Those not read yet, oldest first. */
export function waitingShots(): WaitingShot[] {
  const db = getDb();
  const rows = db.select().from(moneyShots).where(isNull(moneyShots.closedAt)).orderBy(asc(moneyShots.id)).all();
  const queued = targetsWithOpenJob("read_money", "money_shots", rows.map((row) => row.id));
  const problemOf = (shotId: number) =>
    db.select({ error: aiJobs.error }).from(aiJobs).where(and(eq(aiJobs.type, "read_money"), eq(aiJobs.targetId, shotId))).orderBy(desc(aiJobs.id)).limit(1).get()?.error ?? null;
  return rows.map((row) => {
    const { date, time } = added(row);
    const isQueued = queued.has(row.id);
    return { id: row.id, day: dayLabel(date, Date.now()), time, thumb: imageLinks(row.photoKey!).thumb, queued: isQueued, problem: isQueued ? null : problemOf(row.id) };
  });
}

/** Writes down what a screenshot shows and lets go of the image. model: OpenRouter read it in place of Claude. */
export function readMoneyShot(shotId: number, entries: z.output<typeof shotEntry>[], model: string | null): void {
  if (!isWaitingShot(shotId)) throw new ServiceError("conflict", "That screenshot is gone.");
  for (const entry of entries) createNamedEntry(entry, shotId);
  close(shotId, model);
}

/** Egor doesn't want it read after all. */
export function deleteMoneyShot(shotId: number): void {
  if (!isWaitingShot(shotId)) return;
  getDb().transaction(() => {
    dismissOpenJobs("money_shots", shotId, "Deleted in the app.");
    close(shotId, null);
  });
}

function close(shotId: number, model: string | null): void {
  getDb().update(moneyShots).set({ closedAt: new Date(), model }).where(eq(moneyShots.id, shotId)).run();
  // After the transaction around this: if that fails, the image is still needed.
  setImmediate(() => void removeClosedShots());
}

/** Deletes the images of closed screenshots. The scheduler tries again if storage didn't answer. */
export async function removeClosedShots(): Promise<void> {
  try {
    const db = getDb();
    const rows = db.select().from(moneyShots).where(and(isNotNull(moneyShots.closedAt), isNotNull(moneyShots.photoKey))).all();
    if (rows.length === 0) return;
    // Loaded here, so pages that only make links don't load the image library.
    const { removeImage } = await import("@/server/media");
    for (const row of rows) {
      await removeImage(row.photoKey!);
      db.update(moneyShots).set({ photoKey: null }).where(eq(moneyShots.id, row.id)).run();
    }
  } catch (error) {
    reportError("[money] deleting a screenshot failed", error);
  }
}
