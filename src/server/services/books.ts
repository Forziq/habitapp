// Books (Brain): what to read, what is being read and what was made of it. What he wrote along the way is in reading.ts.
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mediaItems, readingLogs, type MediaItem } from "@/db/schema";
import { MEDIA_STATUSES, TAKE_MAX, type BookRef, type MediaStatus } from "@/lib/media";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { defined } from "./validation";

const oneLine = (max: number) => z.string().max(max * 2).transform((text) => text.replace(/\s+/g, " ").trim()).refine((text) => text.length <= max, `Keep it to ${max} characters.`);

/** No defaults here, so a partial update never resets a field that was left out. */
export const bookFields = z.object({
  title: oneLine(200).refine((title) => title !== "", "Give the book a title."),
  author: oneLine(120),
  year: z.number().int().min(-3000).max(2200).nullable().describe("The year it first came out."),
  status: z.enum(MEDIA_STATUSES).describe("backlog: to read. in_progress: reading it. done: read."),
  rating: z.number().int().min(1).max(5).nullable().describe("1 to 5, or null for none."),
  take: oneLine(TAKE_MAX).describe("Egor's one line about it."),
});
/** What the book came from in the public database. Only the app sends it. */
const bookSource = z.object({ externalId: z.string().regex(/^\/works\/OL\d+W$/).nullable() });
export const bookCreateInput = bookFields.partial().required({ title: true });
export const bookUpdateInput = bookFields.partial();
const bookCreate = bookCreateInput.extend(bookSource.partial().shape);
const bookUpdate = bookUpdateInput.extend(bookSource.partial().shape);
export type BookInput = z.input<typeof bookCreate>;
export type BookPatch = z.input<typeof bookUpdate>;

export type BookItem = {
  id: number;
  title: string;
  author: string;
  year: number | null;
  status: MediaStatus;
  rating: number | null;
  take: string;
  startedOn: string | null;
  finishedOn: string | null;
  cover: ImageLinks | null;
  externalId: string | null;
  /** Days with something written about it. */
  daysRead: number;
  /** The last day written about, and the last place noted. */
  lastRead: string | null;
  position: string;
};

export const isLiveBook = and(eq(mediaItems.kind, "book"), isNull(mediaItems.deletedAt));
const isLiveLog = isNull(readingLogs.deletedAt);

function toItems(rows: MediaItem[]): BookItem[] {
  if (rows.length === 0) return [];
  const byBook = new Map<number, { dates: Set<string>; position: string }>();
  const logs = getDb()
    .select({ mediaId: readingLogs.mediaId, date: readingLogs.date, position: readingLogs.position })
    .from(readingLogs)
    .where(and(isLiveLog, inArray(readingLogs.mediaId, rows.map((row) => row.id))))
    .orderBy(desc(readingLogs.date), desc(readingLogs.id))
    .all();
  for (const { mediaId, date, position } of logs) {
    const known = byBook.get(mediaId) ?? { dates: new Set(), position: "" };
    known.dates.add(date);
    known.position ||= position;
    byBook.set(mediaId, known);
  }
  return rows.map(({ id, title, creator, year, status, rating, take, startedOn, finishedOn, coverKey, externalId }) => {
    const read = byBook.get(id);
    return {
      id, title, author: creator, year, status, rating, take, startedOn, finishedOn,
      cover: coverKey ? imageLinks(coverKey) : null,
      externalId,
      daysRead: read?.dates.size ?? 0,
      lastRead: read ? [...read.dates][0] : null,
      position: read?.position ?? "",
    };
  });
}

/** Every book. Those being read come first by when they were last read, then the ones to read in the order they were added, then the read ones, latest first. */
export function listBooks(status?: MediaStatus): BookItem[] {
  const rows = getDb()
    .select()
    .from(mediaItems)
    .where(and(isLiveBook, status && eq(mediaItems.status, status)))
    .orderBy(asc(mediaItems.id))
    .all();
  const order: Record<MediaStatus, number> = { in_progress: 0, backlog: 1, done: 2 };
  const latest = (book: BookItem) => (book.status === "done" ? book.finishedOn : book.status === "in_progress" ? (book.lastRead ?? book.startedOn) : null) ?? "";
  return toItems(rows).sort((a, b) => order[a.status] - order[b.status] || latest(b).localeCompare(latest(a)) || a.id - b.id);
}

export function requireBook(bookId: number): MediaItem {
  const row = getDb().select().from(mediaItems).where(and(eq(mediaItems.id, bookId), isLiveBook)).get();
  if (!row) throw notFound("Unknown book.");
  return row;
}

export function bookItem(bookId: number): BookItem {
  return toItems([requireBook(bookId)])[0];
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

/** The dates that follow from a status: reading starts it, read finishes it, and going back clears what is no longer so. */
function datesFor(status: MediaStatus, before: Pick<MediaItem, "status" | "startedOn" | "finishedOn"> | null): Pick<MediaItem, "startedOn" | "finishedOn"> {
  const today = currentDay();
  if (before?.status === status) return { startedOn: before.startedOn, finishedOn: before.finishedOn };
  if (status === "backlog") return { startedOn: null, finishedOn: null };
  if (status === "in_progress") return { startedOn: before?.startedOn ?? today, finishedOn: null };
  return { startedOn: before?.startedOn ?? null, finishedOn: today };
}

function requireNew(title: string, author: string, except?: number): void {
  const twin = getDb()
    .select({ id: mediaItems.id })
    .from(mediaItems)
    .where(and(isLiveBook, sql`lower(${mediaItems.title}) = lower(${title})`, sql`lower(${mediaItems.creator}) = lower(${author})`))
    .get();
  if (twin && twin.id !== except) throw invalid(`“${title}” is here already.`);
}

export function addBook(input: BookInput): BookItem {
  const { title, author = "", year = null, status = "backlog", rating = null, take = "", externalId = null } = parseInput(bookCreate, input);
  requireNew(title, author);
  const row = getDb()
    .insert(mediaItems)
    .values({ kind: "book", title, creator: author, year, status, rating, take, externalId, ...datesFor(status, null) })
    .returning({ id: mediaItems.id })
    .get();
  return bookItem(row.id);
}

/** Changes the given fields and leaves the others as they are. */
export function updateBook(bookId: number, patch: BookPatch): BookItem {
  const { author, ...changes } = defined(parseInput(bookUpdate, patch));
  if (author === undefined && Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const before = requireBook(bookId);
  const creator = author ?? before.creator;
  if (changes.title !== undefined || author !== undefined) requireNew(changes.title ?? before.title, creator, bookId);
  getDb().update(mediaItems).set({ ...changes, creator, ...datesFor(changes.status ?? before.status, before) }).where(eq(mediaItems.id, bookId)).run();
  return bookItem(bookId);
}

export function setCover(bookId: number, coverKey: string): void {
  getDb().update(mediaItems).set({ coverKey }).where(eq(mediaItems.id, bookId)).run();
}

/** Hidden with its log. Habits and tasks keep their link, so Undo brings everything back. */
export function deleteBook(bookId: number): void {
  requireBook(bookId);
  getDb().update(mediaItems).set({ deletedAt: new Date() }).where(eq(mediaItems.id, bookId)).run();
}

export function restoreBook(bookId: number): void {
  const { changes } = getDb().update(mediaItems).set({ deletedAt: null }).where(eq(mediaItems.id, bookId)).run();
  if (changes === 0) throw notFound("Unknown book.");
}

/** Writing about a book is reading it. */
export function startReading(bookId: number): void {
  const book = requireBook(bookId);
  if (book.status === "backlog") getDb().update(mediaItems).set({ status: "in_progress", ...datesFor("in_progress", book) }).where(eq(mediaItems.id, bookId)).run();
}
