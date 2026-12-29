// Themes and collections of films, shows, books and games. A title is stored once: here is only where it stands, under
// which heading, and why it's there. The rules (what's next, how far) are in lib/collections.ts.
import { and, asc, desc, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { mediaCollectionItems, mediaCollections, mediaItems, mediaPages, type MediaCollection, type MediaItem } from "@/db/schema";
import { COLLECTION_STYLES, COLLECTION_TAGS, GENRES, hasGenre, ITEMS_MAX, LINE_MAX, moveEntry, NAME_MAX, NOTE_MAX, ROUTES, SECTION_MAX, type Entry } from "@/lib/collections";
import { plainTitle } from "@/lib/media";
import { cancelJobRow } from "./ai-queue-rows";
import { invalid, notFound, parseInput } from "./errors";
import { addMedia, isLiveMedia, listMedia, mediaFields, mediaKind, oneLine, requireMedia, updateMedia, type MediaView } from "./media-items";
import { defined, id, idList } from "./validation";

const name = oneLine(NAME_MAX).refine((text) => text !== "", "Give it a name.");
const line = oneLine(LINE_MAX);
const placeFields = z.object({
  section: oneLine(SECTION_MAX).describe("The heading it stands under, e.g. Phase One. Neighbours with the same one are shown together."),
  tag: z.enum(COLLECTION_TAGS).describe("essential: on the short route. optional: only on the full one. extra: worth seeing beside it, never counted."),
  note: oneLine(NOTE_MAX).describe("Why watch this, for this collection only."),
});
const newCollection = z.object({ name, style: z.enum(COLLECTION_STYLES), line: line.default(""), genre: z.enum(GENRES).nullable().default(null), mediaIds: idList.max(ITEMS_MAX).default([]) });
const collectionPatch = z.object({ name, line, genre: z.enum(GENRES).nullable(), route: z.enum(ROUTES), pinned: z.boolean() }).partial();
const placePatch = placeFields.partial();

const isLive = isNull(mediaCollections.deletedAt);
const isIn = eq(mediaCollectionItems.takenOut, false);

/** A title and where it stands. */
export type PlacedTitle = MediaView & Pick<Entry, "section" | "tag" | "note">;
export type CollectionItem = PlacedTitle & { /** By hand, or by the theme's genre. */ addedBy: "hand" | "genre" };
export type CollectionView = Pick<MediaCollection, "id" | "name" | "style" | "line" | "genre" | "route" | "pinned"> & { openedAt: number | null; items: CollectionItem[] };

function requireCollection(collectionId: number): MediaCollection {
  const row = getDb().select().from(mediaCollections).where(and(eq(mediaCollections.id, collectionId), isLive)).get();
  if (!row) throw notFound("Unknown theme or collection.");
  return row;
}

const rowsOf = (collectionIds: number[]) =>
  getDb().select().from(mediaCollectionItems).where(and(inArray(mediaCollectionItems.collectionId, collectionIds), isIn)).orderBy(asc(mediaCollectionItems.position), asc(mediaCollectionItems.id)).all();

function toViews(collections: MediaCollection[]): CollectionView[] {
  const titles = new Map(listMedia().map((item) => [item.id, item]));
  const rows = Map.groupBy(rowsOf(collections.map((one) => one.id)), (row) => row.collectionId);
  return collections.map(({ id: collectionId, name, style, line, genre, route, pinned, openedAt }) => ({
    id: collectionId, name, style, line, genre, route, pinned,
    openedAt: openedAt?.getTime() ?? null,
    items: (rows.get(collectionId) ?? []).flatMap(({ mediaId, section, tag, note, addedBy }) => {
      const title = titles.get(mediaId);
      return title ? [{ ...title, section, tag, note, addedBy }] : [];
    }),
  }));
}

/** Every theme and collection with its titles in order, by name. */
export function listCollections(): CollectionView[] {
  return toViews(getDb().select().from(mediaCollections).where(isLive).all()).sort((a, b) => a.name.localeCompare(b.name));
}

export function getCollection(collectionId: number): CollectionView {
  return toViews([requireCollection(collectionId)])[0];
}

function requireFreeName(wanted: string, except?: number): void {
  const taken = getDb().select({ id: mediaCollections.id, name: mediaCollections.name }).from(mediaCollections).where(isLive).all();
  if (taken.some((one) => one.id !== except && one.name.toLowerCase() === wanted.toLowerCase())) throw invalid(`“${wanted}” is here already.`);
}

export type NewCollection = z.input<typeof newCollection>;

export function createCollection(input: NewCollection): CollectionView {
  const { mediaIds, ...values } = parseInput(newCollection, input);
  requireFreeName(values.name);
  return getDb().transaction((tx) => {
    const { id: collectionId } = tx.insert(mediaCollections).values({ ...values, genre: values.style === "theme" ? values.genre : null }).returning().get();
    if (mediaIds.length > 0) addTitles(collectionId, mediaIds);
    fillThemes();
    return getCollection(collectionId);
  });
}

export type CollectionPatch = z.input<typeof collectionPatch>;

export function updateCollection(collectionId: number, patch: CollectionPatch): CollectionView {
  const changes = defined(parseInput(collectionPatch, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  const before = requireCollection(collectionId);
  if (changes.name !== undefined) requireFreeName(changes.name, collectionId);
  if (changes.genre && before.style !== "theme") throw invalid("Only a theme fills itself.");
  return getDb().transaction((tx) => {
    // One is on top at a time.
    if (changes.pinned) tx.update(mediaCollections).set({ pinned: false }).where(ne(mediaCollections.id, collectionId)).run();
    tx.update(mediaCollections).set(changes).where(eq(mediaCollections.id, collectionId)).run();
    // Another genre brings its own titles. Switched off, the ones that came stay, and no more come.
    if (changes.genre && changes.genre !== before.genre) {
      tx.delete(mediaCollectionItems).where(and(eq(mediaCollectionItems.collectionId, collectionId), eq(mediaCollectionItems.addedBy, "genre"), isIn)).run();
      fillThemes();
    }
    return getCollection(collectionId);
  });
}

/** Its titles stay in the library. */
export function deleteCollection(collectionId: number): MediaCollection {
  const row = requireCollection(collectionId);
  const page = getDb().select({ id: mediaPages.id }).from(mediaPages).where(eq(mediaPages.collectionId, collectionId)).get();
  if (page) cancelJobRow("design_page", "media_pages", page.id);
  getDb().update(mediaCollections).set({ deletedAt: new Date() }).where(eq(mediaCollections.id, collectionId)).run();
  return row;
}

export function restoreCollection(collectionId: number): MediaCollection {
  const row = getDb().update(mediaCollections).set({ deletedAt: null }).where(eq(mediaCollections.id, collectionId)).returning().get();
  if (!row) throw notFound("Unknown theme or collection.");
  return row;
}

/** He had a look at it: Media offers what's next in the one he opened last. */
export function openCollection(collectionId: number): void {
  requireCollection(collectionId);
  getDb().update(mediaCollections).set({ openedAt: new Date() }).where(eq(mediaCollections.id, collectionId)).run();
}

/** At the end, or back where they were if they had been taken out. */
export function addTitles(collectionId: number, mediaIds: number[]): void {
  requireCollection(collectionId);
  getDb().transaction((tx) => {
    const last = tx.select({ position: mediaCollectionItems.position }).from(mediaCollectionItems).where(eq(mediaCollectionItems.collectionId, collectionId)).orderBy(desc(mediaCollectionItems.position)).get()?.position ?? -1;
    if (rowsOf([collectionId]).length + mediaIds.length > ITEMS_MAX * 4) throw invalid("That’s too many for one.");
    [...new Set(mediaIds)].forEach((mediaId, i) => {
      requireMedia(mediaId);
      tx.insert(mediaCollectionItems)
        .values({ collectionId, mediaId, position: last + 1 + i })
        .onConflictDoUpdate({ target: [mediaCollectionItems.collectionId, mediaCollectionItems.mediaId], set: { takenOut: false, addedBy: "hand" } })
        .run();
    });
  });
}

const placeOf = (collectionId: number, mediaId: number) => and(eq(mediaCollectionItems.collectionId, collectionId), eq(mediaCollectionItems.mediaId, mediaId));

function requirePlace(collectionId: number, mediaId: number): void {
  requireCollection(collectionId);
  if (!getDb().select({ id: mediaCollectionItems.id }).from(mediaCollectionItems).where(placeOf(collectionId, mediaId)).get()) throw notFound("That title isn’t in it.");
}

/** Its row stays, so a theme that fills itself doesn't bring it back, and Undo finds its place and note again. */
export function takeOut(collectionId: number, mediaId: number, undo = false): void {
  requirePlace(collectionId, mediaId);
  getDb().update(mediaCollectionItems).set({ takenOut: !undo }).where(placeOf(collectionId, mediaId)).run();
}

export function updatePlace(collectionId: number, mediaId: number, patch: z.input<typeof placePatch>): void {
  const changes = defined(parseInput(placePatch, patch));
  if (Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  requirePlace(collectionId, mediaId);
  getDb().update(mediaCollectionItems).set(changes).where(placeOf(collectionId, mediaId)).run();
}

/** To another place, counted from 0. It takes the heading of what stood there. */
export function moveTitle(collectionId: number, mediaId: number, to: number): void {
  requirePlace(collectionId, mediaId);
  const place = parseInput(z.number().int().min(0), to);
  const order = moveEntry(getCollection(collectionId).items, mediaId, place);
  getDb().transaction((tx) => order.forEach((item, position) => tx.update(mediaCollectionItems).set({ position, section: item.section }).where(placeOf(collectionId, item.id)).run()));
}

/** Gives every theme with a genre the titles that have it: all of them, or one whose details have just come. */
export function fillThemes(mediaId?: number): void {
  const db = getDb();
  const themes = db.select().from(mediaCollections).where(and(isLive, eq(mediaCollections.style, "theme"))).all();
  const titles = db.select().from(mediaItems).where(and(isLiveMedia, mediaId === undefined ? undefined : eq(mediaItems.id, mediaId))).all();
  for (const { id: collectionId, genre } of themes) {
    if (genre === null) continue;
    const fitting = titles.filter((title) => hasGenre(title, genre));
    // One that's there already, or that he took out, stays as it is.
    for (const title of fitting) db.insert(mediaCollectionItems).values({ collectionId, mediaId: title.id, position: title.id, addedBy: "genre" }).onConflictDoNothing().run();
  }
}

/** Which ones a title is in. Without the ones a genre put it in when it's for Claude: that genre is TMDB's. */
export function membership({ byHandOnly = false } = {}): Map<number, number[]> {
  const rows = getDb()
    .select({ mediaId: mediaCollectionItems.mediaId, collectionId: mediaCollectionItems.collectionId })
    .from(mediaCollectionItems)
    .innerJoin(mediaCollections, eq(mediaCollections.id, mediaCollectionItems.collectionId))
    .where(and(isLive, isIn, byHandOnly ? eq(mediaCollectionItems.addedBy, "hand") : undefined))
    .orderBy(asc(mediaCollectionItems.collectionId))
    .all();
  return new Map([...Map.groupBy(rows, (row) => row.mediaId)].map(([mediaId, own]) => [mediaId, own.map((row) => row.collectionId)]));
}

// Claude's way in: a whole collection in one go -----------------------------------------------------

const place = placeFields.partial().shape;
const savedItem = z.union([
  z.strictObject({ id, ...place }),
  z.strictObject({ title: mediaFields.shape.title, kind: mediaKind, year: mediaFields.shape.year.optional(), creator: mediaFields.shape.creator.optional(), minutes: mediaFields.shape.minutes.optional(), ...place }),
]);
export const saveInput = z.strictObject({
  id: id.optional().describe("Leave out to make a new one."),
  name: name.optional(),
  style: z.enum(COLLECTION_STYLES).optional().describe("collection: has an order, a card and a next one to watch. theme: a filter, like Comfort. Needed for a new one, and fixed after that."),
  line: line.optional().describe("One line about it."),
  items: z.array(savedItem).max(ITEMS_MAX).optional().describe("The whole list in order. Each is an id, or a title with its kind and year. Section, tag and note stay as they were where they're left out."),
});

type Named = { id: number; title: string };
export type SavedCollection = { collection: CollectionView; created: boolean; /** New in the library. */ added: Named[]; /** There already. */ matched: Named[]; /** In it before and not in the list: gone from here, still in the library. */ leftOut: Named[] };

/** The title he has already, by kind, name and year. A year that isn't known on one side is no reason to have it twice. */
function findTitle(titles: MediaItem[], { kind, title, year = null }: { kind: string; title: string; year?: number | null }): MediaItem | undefined {
  const same = titles.filter((one) => one.kind === kind && plainTitle(one.title) === plainTitle(title));
  return same.find((one) => one.year === year) ?? same.find((one) => one.year === null || year === null);
}

/** Makes one or changes it, all or nothing. A title that isn't in `items` leaves the collection, never the library. */
export function saveCollection(input: z.input<typeof saveInput>): SavedCollection {
  const { id: existing, items, ...details } = parseInput(saveInput, input);
  return getDb().transaction((tx) => {
    let collectionId: number;
    if (existing === undefined) {
      if (!details.name || !details.style) throw invalid("A new one needs a name and a style.");
      collectionId = createCollection({ name: details.name, style: details.style, line: details.line }).id;
    } else {
      const before = requireCollection(existing);
      if (details.style && details.style !== before.style) throw invalid(`“${before.name}” is a ${before.style}, and stays one.`);
      const changes = defined({ name: details.name, line: details.line });
      if (Object.keys(changes).length > 0) updateCollection(existing, changes);
      else if (items === undefined) throw invalid("Nothing to change.");
      collectionId = existing;
    }

    const [added, matched]: Named[][] = [[], []];
    const kept = new Set<number>();
    items?.forEach((item, position) => {
      const { section, tag, note } = item;
      let title: Pick<MediaItem, "id" | "title">;
      if ("id" in item) title = requireMedia(item.id);
      else {
        const { kind, title: wanted, year = null, creator = "", minutes = null } = item;
        const found = findTitle(tx.select().from(mediaItems).where(isLiveMedia).orderBy(asc(mediaItems.id)).all(), { kind, title: wanted, year });
        title = found ?? addMedia({ kind, title: wanted, year, creator, minutes }, "claude");
        // Only what is missing: what's there already is his.
        const missing = found && defined({ year: found.year === null && year !== null ? year : undefined, creator: found.creator === "" && creator ? creator : undefined, minutes: found.minutes === null && minutes !== null ? minutes : undefined });
        if (missing && Object.keys(missing).length > 0) updateMedia(found.id, missing, "claude");
        if (!found) added.push({ id: title.id, title: title.title });
      }
      if (kept.has(title.id)) throw invalid(`“${title.title}” is in the list twice.`);
      kept.add(title.id);
      if (!added.some((one) => one.id === title.id)) matched.push({ id: title.id, title: title.title });
      const values = { position, takenOut: false, addedBy: "hand" as const, ...defined({ section, tag, note }) };
      tx.insert(mediaCollectionItems).values({ collectionId, mediaId: title.id, ...values }).onConflictDoUpdate({ target: [mediaCollectionItems.collectionId, mediaCollectionItems.mediaId], set: values }).run();
    });

    let leftOut: Named[] = [];
    if (items) {
      // What a genre put there isn't Claude's to leave out: it was never told about it.
      const gone = and(eq(mediaCollectionItems.collectionId, collectionId), isIn, eq(mediaCollectionItems.addedBy, "hand"), notInArray(mediaCollectionItems.mediaId, [...kept]));
      leftOut = tx.select({ id: mediaItems.id, title: mediaItems.title }).from(mediaCollectionItems).innerJoin(mediaItems, eq(mediaItems.id, mediaCollectionItems.mediaId)).where(and(gone, isLiveMedia)).all();
      tx.update(mediaCollectionItems).set({ takenOut: true }).where(gone).run();
    }
    return { collection: getCollection(collectionId), created: existing === undefined, added, matched, leftOut };
  });
}

