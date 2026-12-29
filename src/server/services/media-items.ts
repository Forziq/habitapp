// Films, shows, books and games (Brain): what is in the backlog, what is under way and what he made of the rest.
// What only books have, the reading log and the links to habits and tasks, is in books.ts and reading.ts.
import { and, asc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mediaItems, mediaScenes, readingLogs, type MediaItem } from "@/db/schema";
import { MEDIA_KINDS, MEDIA_STATUSES, MEDIA_WORDS, TAKE_MAX, TMDB_FIELDS, type MediaKind, type MediaStatus, type TmdbField } from "@/lib/media";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { defined, id, stars } from "./validation";

export const oneLine = (max: number) => z.string().max(max * 2).transform((text) => text.replace(/\s+/g, " ").trim()).refine((text) => text.length <= max, `Keep it to ${max} characters.`);

export const mediaKind = z.enum(MEDIA_KINDS);
/** No defaults here, so a partial update never resets a field that was left out. */
export const mediaFields = z.object({
  title: oneLine(200).refine((title) => title !== "", "Give it a title."),
  creator: oneLine(120).describe("A film's director, a show's channel or service, a book's author, a game's studio."),
  year: z.number().int().min(-3000).max(2200).nullable().describe("The year it first came out."),
  status: z.enum(MEDIA_STATUSES).describe("backlog: still to watch, read or play. in_progress: under way. done: finished."),
  rating: stars.nullable().describe("0.5 to 5 in halves, or null for none."),
  take: oneLine(TAKE_MAX).describe("Egor's one line about it."),
  minutes: z.number().int().min(1).max(200_000).nullable().describe("How long the whole of it takes, in minutes: a show's every episode. Null when it isn't known."),
});
/** Only the app sends these: a book's pages, where the details came from (TMDB, Open Library, TVmaze or Wikipedia), and which of them are TMDB's. */
const appOnly = z.object({
  pages: z.number().int().min(1).max(20_000).nullable(),
  externalId: z.string().regex(/^(\/works\/OL\d+W|(tvmaze|wikipedia|tmdb:movie|tmdb:tv):\d+)$/).nullable(),
  fromTmdb: z.array(z.enum(TMDB_FIELDS)),
});
const mediaUpdate = mediaFields.extend(appOnly.shape).partial();
const mediaCreate = mediaUpdate.required({ title: true }).extend({ kind: mediaKind });
export type MediaInput = z.input<typeof mediaCreate>;
export type MediaPatch = z.input<typeof mediaUpdate>;

/** Who fills something in: what TMDB says may not go to Claude, what these two say may. */
export type Teller = "owner" | "claude";

const SHOWN = ["id", "kind", "title", "creator", "year", "status", "rating", "take", "startedOn", "finishedOn", "externalId", "minutes", "minutesFrom", "pages", "seasons", "episodes", "releasedOn", "genres", "language", "detailsState"] as const;
export type MediaView = Pick<MediaItem, (typeof SHOWN)[number]> & { cover: ImageLinks | null };

export const isLiveMedia = isNull(mediaItems.deletedAt);

const toView = (row: MediaItem): MediaView => ({
  ...(Object.fromEntries(SHOWN.map((name) => [name, row[name]])) as Pick<MediaItem, (typeof SHOWN)[number]>),
  cover: row.coverKey ? imageLinks(row.coverKey) : null,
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

/** Everything TMDB filled in, as it was before. Its pictures have files too, so they're seen to where those are. */
export function withoutTmdb(row: MediaItem): Partial<MediaItem> {
  const gone = new Set(row.tmdbFields);
  return {
    ...(gone.has("creator") && { creator: "" }),
    ...(gone.has("year") && { year: null }),
    ...(gone.has("minutes") && { minutes: null, minutesFrom: null }),
    seasons: null, episodes: null, releasedOn: null, genres: [], language: null, detailsCheckedAt: null,
    tmdbFields: row.tmdbFields.filter((field) => field === "cover"),
    ...(row.externalId?.startsWith("tmdb:") && { externalId: null }),
  };
}

/** Its details and cover are looked up later (media-details.ts), so adding never waits for them. */
export function addMedia(input: MediaInput, by: Teller = "owner"): MediaView {
  const { kind, title, creator = "", year = null, status = "backlog", rating = null, take = "", minutes = null, pages = null, externalId = null, fromTmdb = [] } = parseInput(mediaCreate, input);
  requireNew({ kind, title, creator, year });
  const row = getDb()
    .insert(mediaItems)
    .values({
      kind, title, creator, year, status, rating, take, minutes, pages, externalId,
      minutesFrom: minutes === null ? null : by,
      tmdbFields: fromTmdb,
      detailsState: "waiting",
      detailsCheckedAt: fromTmdb.length > 0 ? new Date() : null,
      ...datesFor(status, null),
    })
    .returning()
    .get();
  return toView(row);
}

/** Changes the given fields and leaves the others as they are. */
export function updateMedia(mediaId: number, patch: MediaPatch, by: Teller = "owner"): MediaView {
  const { fromTmdb = [], ...changes } = defined(parseInput(mediaUpdate, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const before = requireMedia(mediaId);
  if (changes.title !== undefined || changes.creator !== undefined || changes.year !== undefined) requireNew({ ...before, ...changes }, mediaId);
  // Another title in the database: what was known of the old one goes, and the new one is looked up.
  const another = changes.externalId !== undefined && changes.externalId !== before.externalId;
  const base = another ? withoutTmdb(before) : {};
  const fields = base.tmdbFields ?? before.tmdbFields;
  const typed = (["creator", "year", "minutes"] as const).filter((field) => changes[field] !== undefined && changes[field] !== before[field]);
  const kept = fields.filter((field) => !(typed as TmdbField[]).includes(field) && !fromTmdb.includes(field));
  // Named better, one that couldn't be found may be found now.
  const askAgain = another || ((before.detailsState === "unsure" || before.detailsState === "missing") && (changes.title !== undefined || changes.year !== undefined));
  getDb()
    .update(mediaItems)
    .set({
      ...base,
      ...changes,
      ...datesFor(changes.status ?? before.status, before),
      ...(changes.minutes !== undefined && changes.minutes !== before.minutes && { minutesFrom: changes.minutes === null ? null : by }),
      tmdbFields: [...kept, ...fromTmdb],
      ...(askAgain && { detailsState: "waiting" as const, detailsCheckedAt: fromTmdb.length > 0 ? new Date() : null }),
    })
    .where(eq(mediaItems.id, mediaId))
    .run();
  // What hung round the other one's poster goes with it.
  if (another && before.externalId !== null) getDb().update(mediaScenes).set({ recipe: null, state: "waiting", note: "", batchId: null, askedAt: new Date(), updatedAt: new Date() }).where(eq(mediaScenes.mediaId, mediaId)).run();
  return mediaItem(mediaId);
}

/** Returns the key of the one it had. */
export function setCover(mediaId: number, { key: coverKey, colours, ground }: { key: string } & Pick<MediaItem, "colours" | "ground">, fromTmdb = false): string | null {
  const { coverKey: before, tmdbFields } = requireMedia(mediaId);
  const others = tmdbFields.filter((field) => field !== "cover");
  getDb().update(mediaItems).set({ coverKey, colours, ground, tmdbFields: fromTmdb ? [...others, "cover"] : others }).where(eq(mediaItems.id, mediaId)).run();
  return before;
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

export const deleteInput = z.array(id).min(1).max(100);

/** Up to a hundred titles hidden at once, or brought back. All or none of them. */
export function deleteMany(mediaIds: number[], undo: boolean): Pick<MediaItem, "id" | "kind" | "title">[] {
  const ids = [...new Set(parseInput(deleteInput, mediaIds))];
  return getDb().transaction((tx) => {
    ids.forEach(undo ? restoreMedia : deleteMedia);
    return tx.select({ id: mediaItems.id, kind: mediaItems.kind, title: mediaItems.title }).from(mediaItems).where(inArray(mediaItems.id, ids)).orderBy(asc(mediaItems.id)).all();
  });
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
