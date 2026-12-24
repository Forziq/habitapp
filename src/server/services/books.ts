// What only books have: how far he is, and the habits and tasks that are about them. The rest is in media-items.ts,
// and what he wrote along the way in reading.ts.
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { mediaItems, readingLogs, type MediaItem } from "@/db/schema";
import type { BookRef, MediaStatus } from "@/lib/media";
import { invalid, notFound } from "./errors";
import { datesFor, isLiveMedia, listMedia, mediaItem, type MediaView } from "./media-items";

type Reading = {
  /** Days with something written about it. */
  daysRead: number;
  /** The last day written about, and the last place noted. */
  lastRead: string | null;
  position: string;
};
export type BookItem = MediaView & Reading;

export const isLiveBook = and(eq(mediaItems.kind, "book"), isLiveMedia);
const isLiveLog = isNull(readingLogs.deletedAt);

function withReading(books: MediaView[]): BookItem[] {
  if (books.length === 0) return [];
  const byBook = new Map<number, { dates: Set<string>; position: string }>();
  const logs = getDb()
    .select({ mediaId: readingLogs.mediaId, date: readingLogs.date, position: readingLogs.position })
    .from(readingLogs)
    .where(and(isLiveLog, inArray(readingLogs.mediaId, books.map((book) => book.id))))
    .orderBy(desc(readingLogs.date), desc(readingLogs.id))
    .all();
  for (const { mediaId, date, position } of logs) {
    const known = byBook.get(mediaId) ?? { dates: new Set(), position: "" };
    known.dates.add(date);
    known.position ||= position;
    byBook.set(mediaId, known);
  }
  return books.map((book) => {
    const read = byBook.get(book.id);
    return { ...book, daysRead: read?.dates.size ?? 0, lastRead: read ? [...read.dates][0] : null, position: read?.position ?? "" };
  });
}

/** What is under way comes first, by when he was last at it: for a book the last day he wrote about it. */
function lastTouchedFirst<T extends MediaView & Partial<Reading>>(items: T[]): T[] {
  const latest = (item: T) => item.lastRead ?? item.startedOn ?? "";
  const active = items.filter((item) => item.status === "in_progress").sort((a, b) => latest(b).localeCompare(latest(a)));
  return [...active, ...items.filter((item) => item.status !== "in_progress")];
}

/** Every book: being read, then to read in the order they were added, then read, latest first. */
export function listBooks(status?: MediaStatus): BookItem[] {
  return lastTouchedFirst(withReading(listMedia({ kind: "book", status })));
}

export type ShelfItem = MediaView & Partial<Reading>;

/** Films, shows, books and games together, in the same order. Books say how far he is. */
export function mediaShelf(): ShelfItem[] {
  const books = new Map(listBooks().map((book) => [book.id, book]));
  return lastTouchedFirst(listMedia().map((item) => books.get(item.id) ?? item));
}

export function requireBook(bookId: number): MediaItem {
  const row = getDb().select().from(mediaItems).where(and(eq(mediaItems.id, bookId), isLiveBook)).get();
  if (!row) throw notFound("Unknown book.");
  return row;
}

export function bookItem(bookId: number): BookItem {
  requireBook(bookId);
  return withReading([mediaItem(bookId)])[0];
}

/** The books with these ids, for the habits and tasks that link to them. Deleted ones are left out. */
export function bookRefs(ids: (number | null)[]): Map<number, BookRef> {
  const wanted = [...new Set(ids.filter((bookId) => bookId !== null))];
  if (wanted.length === 0) return new Map();
  const rows = getDb().select({ id: mediaItems.id, title: mediaItems.title, status: mediaItems.status }).from(mediaItems).where(and(isLiveBook, inArray(mediaItems.id, wanted))).all();
  return new Map(rows.map((row) => [row.id, row]));
}

/** A new link needs a book that is still to be read or being read. */
export function requireLinkable(bookId: number): void {
  if (requireBook(bookId).status === "done") throw invalid("That book is read. Pick one you’re still reading.");
}

/** Books that a habit or task can be linked to. */
export function openBooks(): BookRef[] {
  return listBooks().filter((book) => book.status !== "done").map(({ id, title, status }) => ({ id, title, status }));
}

/** Writing about a book is reading it. */
export function startReading(bookId: number): void {
  const book = requireBook(bookId);
  if (book.status === "backlog") getDb().update(mediaItems).set({ status: "in_progress", ...datesFor("in_progress", book) }).where(eq(mediaItems.id, bookId)).run();
}
