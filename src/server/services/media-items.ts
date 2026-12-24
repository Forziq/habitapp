// Films, shows, books and games (Brain): what is in the backlog, what is under way and what he made of the rest.
// What only books have, the reading log and the links to habits and tasks, is in books.ts and reading.ts.
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mediaItems, readingLogs, type MediaItem } from "@/db/schema";
import { MEDIA_KINDS, MEDIA_STATUSES, MEDIA_WORDS, TAKE_MAX, type MediaKind, type MediaStatus } from "@/lib/media";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { defined } from "./validation";

const oneLine = (max: number) => z.string().max(max * 2).transform((text) => text.replace(/\s+/g, " ").trim()).refine((text) => text.length <= max, `Keep it to ${max} characters.`);

export const mediaKind = z.enum(MEDIA_KINDS);
/** No defaults here, so a partial update never resets a field that was left out. */
export const mediaFields = z.object({
  title: oneLine(200).refine((title) => title !== "", "Give it a title."),
  creator: oneLine(120).describe("A film's director, a show's channel or service, a book's author, a game's studio."),
  year: z.number().int().min(-3000).max(2200).nullable().describe("The year it first came out."),
  status: z.enum(MEDIA_STATUSES).describe("backlog: still to watch, read or play. in_progress: under way. done: finished."),
  rating: z.number().int().min(1).max(5).nullable().describe("1 to 5, or null for none."),
  take: oneLine(TAKE_MAX).describe("Egor's one line about it."),
});
/** Where the details came from: Open Library, TVmaze or Wikipedia. Only the app sends it. */
const source = z.object({ externalId: z.string().regex(/^(\/works\/OL\d+W|(tvmaze|wikipedia):\d+)$/).nullable() });
const mediaCreate = mediaFields.extend(source.shape).partial().required({ title: true }).extend({ kind: mediaKind });
const mediaUpdate = mediaFields.extend(source.shape).partial();
export type MediaInput = z.input<typeof mediaCreate>;
export type MediaPatch = z.input<typeof mediaUpdate>;

export type MediaView = Pick<MediaItem, "id" | "kind" | "title" | "creator" | "year" | "status" | "rating" | "take" | "startedOn" | "finishedOn" | "externalId"> & { cover: ImageLinks | null };

export const isLiveMedia = isNull(mediaItems.deletedAt);

const toView = ({ id, kind, title, creator, year, status, rating, take, startedOn, finishedOn, externalId, coverKey }: MediaItem): MediaView => ({
  id, kind, title, creator, year, status, rating, take, startedOn, finishedOn, externalId,
  cover: coverKey ? imageLinks(coverKey) : null,
});

const ORDER: Record<MediaStatus, number> = { in_progress: 0, backlog: 1, done: 2 };

/** What is under way comes first, latest start first, then the backlog in the order it was added, then what is done, latest first. */
export function listMedia({ kind, status }: { kind?: MediaKind; status?: MediaStatus } = {}): MediaView[] {
  const latest = (item: MediaItem) => (item.status === "done" ? item.finishedOn : item.status === "in_progress" ? item.startedOn : null) ?? "";
  return getDb()
    .select()
    .from(mediaItems)
    .where(and(isLiveMedia, kind && eq(mediaItems.kind, kind), status && eq(mediaItems.status, status)))
    .orderBy(asc(mediaItems.id))
    .all()
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || latest(b).localeCompare(latest(a)) || a.id - b.id)
    .map(toView);
}

export function requireMedia(mediaId: number): MediaItem {
  const row = getDb().select().from(mediaItems).where(and(eq(mediaItems.id, mediaId), isLiveMedia)).get();
  if (!row) throw notFound("Unknown title.");
  return row;
}

export function mediaItem(mediaId: number): MediaView {
  return toView(requireMedia(mediaId));
}

/** The dates that follow from a status: starting sets one, finishing the other, and going back clears what is no longer so. */
export function datesFor(status: MediaStatus, before: Pick<MediaItem, "status" | "startedOn" | "finishedOn"> | null): Pick<MediaItem, "startedOn" | "finishedOn"> {
  const today = currentDay();
  if (before?.status === status) return { startedOn: before.startedOn, finishedOn: before.finishedOn };
  if (status === "backlog") return { startedOn: null, finishedOn: null };
  if (status === "in_progress") return { startedOn: before?.startedOn ?? today, finishedOn: null };
  return { startedOn: before?.startedOn ?? null, finishedOn: today };
}

/** Remakes share a title, so two known years that differ make two titles. */
function requireNew({ kind, title, creator, year }: Pick<MediaItem, "kind" | "title" | "creator" | "year">, except?: number): void {
  const twins = getDb()
    .select({ id: mediaItems.id, year: mediaItems.year })
    .from(mediaItems)
    .where(and(isLiveMedia, eq(mediaItems.kind, kind), sql`lower(${mediaItems.title}) = lower(${title})`, sql`lower(${mediaItems.creator}) = lower(${creator})`))
    .all();
  if (twins.some((twin) => twin.id !== except && (twin.year === null || year === null || twin.year === year))) throw invalid(`“${title}” is here already.`);
}

export function addMedia(input: MediaInput): MediaView {
  const { kind, title, creator = "", year = null, status = "backlog", rating = null, take = "", externalId = null } = parseInput(mediaCreate, input);
  requireNew({ kind, title, creator, year });
  const row = getDb()
    .insert(mediaItems)
    .values({ kind, title, creator, year, status, rating, take, externalId, ...datesFor(status, null) })
    .returning()
    .get();
  return toView(row);
}

/** Changes the given fields and leaves the others as they are. */
export function updateMedia(mediaId: number, patch: MediaPatch): MediaView {
  const changes = defined(parseInput(mediaUpdate, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const before = requireMedia(mediaId);
  if (changes.title !== undefined || changes.creator !== undefined || changes.year !== undefined) requireNew({ ...before, ...changes }, mediaId);
  getDb().update(mediaItems).set({ ...changes, ...datesFor(changes.status ?? before.status, before) }).where(eq(mediaItems.id, mediaId)).run();
  return mediaItem(mediaId);
}

export function setCover(mediaId: number, coverKey: string): void {
  getDb().update(mediaItems).set({ coverKey }).where(eq(mediaItems.id, mediaId)).run();
}

/** Hidden, a book with its log. Habits and tasks keep their link, so Undo brings everything back. */
export function deleteMedia(mediaId: number): void {
  requireMedia(mediaId);
  getDb().update(mediaItems).set({ deletedAt: new Date() }).where(eq(mediaItems.id, mediaId)).run();
}

export function restoreMedia(mediaId: number): void {
  const { changes } = getDb().update(mediaItems).set({ deletedAt: null }).where(eq(mediaItems.id, mediaId)).run();
  if (changes === 0) throw notFound("Unknown title.");
}

export type MediaStats = {
  /** How many were finished, by kind. */
  finished: Record<MediaKind, number>;
  /** Those that were finished, best rated first, then the latest. */
  items: MediaView[];
  /** Days with something written about a book. */
  daysRead: number;
};

/** What was finished and read between two days, both included, for the reviews and Wrapped. */
export function mediaStats(from: string, to: string): MediaStats {
  const items = listMedia({ status: "done" })
    .filter(({ finishedOn }) => finishedOn !== null && finishedOn >= from && finishedOn <= to)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const { daysRead } = getDb()
    .select({ daysRead: sql<number>`count(distinct ${readingLogs.date})` })
    .from(readingLogs)
    .innerJoin(mediaItems, eq(mediaItems.id, readingLogs.mediaId))
    .where(and(isLiveMedia, isNull(readingLogs.deletedAt), gte(readingLogs.date, from), lte(readingLogs.date, to)))
    .get()!;
  const count = (kind: MediaKind) => items.filter((item) => item.kind === kind).length;
  return { finished: { film: count("film"), show: count("show"), book: count("book"), game: count("game") }, items, daysRead };
}

/** For the app's search: films, shows and games by title or who made them. Books come with their log. */
export function searchMedia(query: string, limit: number): Pick<MediaView, "id" | "kind" | "title" | "creator">[] {
  const wanted = query.toLowerCase();
  return listMedia()
    .filter(({ kind, title, creator }) => kind !== "book" && `${title}\n${creator}`.toLowerCase().includes(wanted))
    .slice(0, limit)
    .map(({ id, kind, title, creator }) => ({ id, kind, title, creator }));
}

/** "the film", as the activity log puts it. */
export const named = ({ kind, title }: { kind: MediaKind; title: string }) => `the ${MEDIA_WORDS[kind].one} “${title}”`;
