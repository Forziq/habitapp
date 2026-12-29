// Fills in what a title is missing, a few a minute: cover, running time, release date, genres. What he or Claude typed is
// never overwritten. TMDB lets nothing be kept over six months without asking again, so its titles are asked for once more
// after five, and what couldn't be is removed.
import { and, asc, eq, isNotNull, isNull, lt, ne, or, like } from "drizzle-orm";
import { getDb } from "@/db/client";
import { mediaItems, type MediaItem } from "@/db/schema";
import { env } from "@/server/env";
import { dropPicture, previewPicture, savePicture, storedLook } from "@/server/media-covers";
import { findMedia, identify, LookupError, smallCover, titleDetails, type FoundMedia, type TitleDetails } from "@/server/media-lookup";
import { reportError } from "@/server/report-error";
import { fillThemes } from "./collections";
import { invalid } from "./errors";
import { isLiveMedia, requireMedia, updateMedia, withoutTmdb } from "./media-items";

/** How many titles a minute. */
const EACH_TIME = 10;
const DAY_MS = 86_400_000;
const ASK_AGAIN_MS = 150 * DAY_MS;
const KEEP_MS = 180 * DAY_MS;
const RETRY_MS = 60 * 60_000;
const PAUSE_MS = 10 * 60_000;

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { detailsFetching?: Promise<void>; detailsPausedUntil?: number; detailsRetryAt?: Map<number, number>; lookRetryAt?: Map<number, number> };
const retryAt = () => (shared.detailsRetryAt ??= new Map());
const lookRetryAt = () => (shared.lookRetryAt ??= new Map());

const fromTmdb = (externalId: string | null): externalId is string => externalId?.startsWith("tmdb:") ?? false;
const isTmdbs = or(like(mediaItems.externalId, "tmdb:%"), ne(mediaItems.tmdbFields, []));

/** The queue first, in the order it was added to, then what is five months old. */
function dueTitles(now: number): MediaItem[] {
  const db = getDb();
  const waiting = db.select().from(mediaItems).where(and(isLiveMedia, eq(mediaItems.detailsState, "waiting"))).orderBy(asc(mediaItems.id)).all();
  const old = env.tmdbToken === null ? [] : db.select().from(mediaItems).where(and(isLiveMedia, ne(mediaItems.detailsState, "waiting"), like(mediaItems.externalId, "tmdb:%"), lt(mediaItems.detailsCheckedAt, new Date(now - ASK_AGAIN_MS)))).all();
  return [...waiting, ...old].filter(({ id }) => (retryAt().get(id) ?? 0) <= now).slice(0, EACH_TIME);
}

/** What has been found for a title: from TMDB everything, from the others what their search says. */
type Found = Pick<TitleDetails, "creator" | "year" | "cover"> & Partial<TitleDetails> & { pages?: number | null };

/** Writes it down, unless he changed the title or removed it while it was being looked up. */
async function fill(row: MediaItem, externalId: string, found: Found): Promise<void> {
  const isTmdb = fromTmdb(externalId);
  // Its picture is fetched only where it will be used.
  const wantsCover = row.coverKey === null || row.tmdbFields.includes("cover");
  const [cover, backdrop] = [wantsCover ? await savePicture(found.cover) : null, await savePicture(found.backdrop)];
  const now = getDb().select().from(mediaItems).where(and(eq(mediaItems.id, row.id), isLiveMedia)).get();
  const same = now && now.title === row.title && now.year === row.year && now.externalId === row.externalId && now.coverKey === row.coverKey;
  if (!same) return void (await Promise.all([dropPicture(cover?.key ?? null), dropPicture(backdrop?.key ?? null)]));

  const may = (field: "creator" | "year" | "minutes", empty: boolean) => empty || now.tmdbFields.includes(field);
  const taken = {
    creator: may("creator", now.creator === "") && found.creator !== "",
    year: may("year", now.year === null) && found.year !== null,
    minutes: may("minutes", now.minutes === null) && Boolean(found.minutes),
    cover: cover !== null,
  };
  const values: Partial<MediaItem> = {
    externalId,
    detailsState: "done",
    ...(taken.creator && { creator: found.creator }),
    ...(taken.year && { year: found.year }),
    ...(taken.minutes && { minutes: found.minutes, minutesFrom: "tmdb" as const }),
    ...(cover && { coverKey: cover.key, colours: cover.colours, ground: cover.ground }),
    ...(now.pages === null && found.pages && { pages: found.pages }),
    tmdbFields: isTmdb ? (["creator", "year", "minutes", "cover"] as const).filter((field) => taken[field] || now.tmdbFields.includes(field)) : now.tmdbFields.filter((field) => !taken[field]),
    ...(isTmdb && {
      detailsCheckedAt: new Date(),
      seasons: found.seasons ?? null,
      episodes: found.episodes ?? null,
      releasedOn: found.releasedOn ?? null,
      genres: found.genres ?? [],
      language: found.language ?? null,
      ...(backdrop && { backdropKey: backdrop.key }),
    }),
  };
  getDb().update(mediaItems).set(values).where(eq(mediaItems.id, row.id)).run();
  fillThemes(row.id);
  if (cover) await dropPicture(now.coverKey);
  if (backdrop) await dropPicture(now.backdropKey);
}

const setState = (row: MediaItem, detailsState: MediaItem["detailsState"]) =>
  getDb().update(mediaItems).set({ detailsState }).where(and(eq(mediaItems.id, row.id), eq(mediaItems.title, row.title), eq(mediaItems.detailsState, "waiting"))).run();

async function look(row: MediaItem): Promise<void> {
  if (fromTmdb(row.externalId) && env.tmdbToken !== null) return fill(row, row.externalId, await titleDetails(row.externalId, row.title));
  const { match, any } = await identify(row);
  // One he picked himself is that one, even when nobody has more to say about it.
  if (!match) return void setState(row, row.externalId !== null ? "done" : any ? "unsure" : "missing");
  await fill(row, match.externalId, fromTmdb(match.externalId) ? await titleDetails(match.externalId, row.title) : match);
}

/** What TMDB said and wasn't asked for again in six months, deleted titles included. */
async function removeExpired(now: number): Promise<void> {
  const rows = getDb().select().from(mediaItems).where(and(isTmdbs, lt(mediaItems.detailsCheckedAt, new Date(now - KEEP_MS)))).all();
  for (const row of rows) await forget(row);
}

async function forget(row: MediaItem): Promise<void> {
  const cover = row.tmdbFields.includes("cover");
  getDb().update(mediaItems).set({ ...withoutTmdb(row), tmdbFields: [], backdropKey: null, ...(cover && { coverKey: null, colours: null, ground: null }), detailsState: "waiting" }).where(eq(mediaItems.id, row.id)).run();
  if (cover) await dropPicture(row.coverKey);
  await dropPicture(row.backdropKey);
}

/** Covers that came before their ground was kept, or whose picture couldn't be read then. */
async function fillLooks(now: number): Promise<void> {
  const rows = getDb().select({ id: mediaItems.id, coverKey: mediaItems.coverKey }).from(mediaItems).where(and(isLiveMedia, isNotNull(mediaItems.coverKey), isNull(mediaItems.ground))).orderBy(asc(mediaItems.id)).all();
  for (const { id, coverKey } of rows.filter((row) => (lookRetryAt().get(row.id) ?? 0) <= now).slice(0, EACH_TIME)) {
    const look = await storedLook(coverKey!).catch(() => null);
    if (look) getDb().update(mediaItems).set(look).where(and(eq(mediaItems.id, id), eq(mediaItems.coverKey, coverKey!))).run();
    else lookRetryAt().set(id, now + RETRY_MS);
  }
}

async function run(now: number): Promise<void> {
  await fillLooks(now);
  await removeExpired(now);
  if ((shared.detailsPausedUntil ?? 0) > now) return;
  for (const row of dueTitles(now)) {
    try {
      await look(row);
      retryAt().delete(row.id);
    } catch (error) {
      retryAt().set(row.id, now + RETRY_MS);
      const status = error instanceof LookupError ? error.status : null;
      if (status === 404 && fromTmdb(row.externalId)) {
        // TMDB took the title down: it's looked for by its name again.
        await forget(row);
        continue;
      }
      reportError("[media] details failed", error);
      // Turned away: the others would be too, so all of them wait. A wrong token won't be right in ten minutes.
      if (status !== null) return void (shared.detailsPausedUntil = now + (status === 401 ? RETRY_MS : PAUSE_MS));
    }
  }
}

/** Every minute, and right after he adds one. One round at a time. */
export function refreshDueDetails(now = Date.now()): Promise<void> {
  if (env.demo) return Promise.resolve();
  return (shared.detailsFetching ??= run(now)
    .catch((error) => reportError("[media] details failed", error))
    .finally(() => {
      shared.detailsFetching = undefined;
    }));
}

/** Its poster and the colours of its page now, when they haven't come by themselves yet: Claude is about to look at them. */
export async function bringPoster(mediaId: number): Promise<void> {
  if (env.demo) return;
  await shared.detailsFetching;
  const row = requireMedia(mediaId);
  try {
    if (row.coverKey === null && row.detailsState === "waiting") await look(row);
    const { coverKey, ground } = requireMedia(mediaId);
    const colours = coverKey !== null && ground === null ? await storedLook(coverKey) : null;
    if (colours) getDb().update(mediaItems).set(colours).where(and(eq(mediaItems.id, mediaId), eq(mediaItems.coverKey, coverKey!))).run();
  } catch (error) {
    reportError("[media] details failed", error);
  }
}

export type TitleChoice = { externalId: string; title: string; creator: string; year: number | null; poster: string | null };

const search = (row: MediaItem): Promise<FoundMedia[] | null> => findMedia(row.kind, row.title);

/** "Which one is it?": up to six it could be, with their posters. Null: nobody can be asked now. */
export async function titleChoices(mediaId: number): Promise<TitleChoice[] | null> {
  const found = await search(requireMedia(mediaId));
  return found && Promise.all(found.map(async ({ externalId, title, creator, year, cover }) => ({ externalId, title, creator, year, poster: await previewPicture(cover && smallCover(cover)) })));
}

/** His answer. Null: none of them. */
export async function chooseTitle(mediaId: number, externalId: string | null): Promise<void> {
  const row = requireMedia(mediaId);
  if (externalId === null) return void getDb().update(mediaItems).set({ detailsState: "done" }).where(eq(mediaItems.id, mediaId)).run();
  const found = (await search(row))?.find((one) => one.externalId === externalId);
  if (!found) throw invalid("That one can't be found any more. Try again.");
  if (row.externalId !== externalId) updateMedia(mediaId, { externalId });
  const chosen = requireMedia(mediaId);
  try {
    await fill(chosen, externalId, fromTmdb(externalId) ? await titleDetails(externalId, row.title) : found);
  } catch (error) {
    // It stays in the queue, with the right name on it now.
    reportError("[media] details failed", error);
  }
}
