// What a title's page looks like: its poster's colours, and the scene Claude drew for it as a recipe (lib/scene.ts). Claude
// draws one in a chat, or six at a time from his queue. The next six wait until Egor has answered each of those.
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiJobs, mediaItems, mediaSceneBatches, mediaScenes, type MediaItem, type MediaScene } from "@/db/schema";
import { OPEN_STATUSES } from "@/lib/ai-queue";
import { watchNext } from "@/lib/collections";
import { SCENE_BATCH, SCENE_NOTE_MAX, type Background } from "@/lib/media";
import { posterPage, type PosterPage } from "@/lib/poster-colours";
import { isGround, type Ground } from "@/lib/poster-ground";
import { fitScene, sceneRecipe, unseen, type SceneRecipe } from "@/lib/scene";
import { SCENE_GUIDE } from "@/lib/scene-guide";
import { env } from "@/server/env";
import { dismissOpenJobs, queueJobRow } from "./ai-queue-rows";
import { listCollections } from "./collections";
import { conflict, invalid, parseInput } from "./errors";
import { isLiveMedia, oneLine, requireMedia } from "./media-items";
import { currentDay } from "./settings";
import { id } from "./validation";

export type TitleLook = PosterPage & { scene: SceneRecipe | null };

const sceneRow = (mediaId: number): MediaScene | undefined => getDb().select().from(mediaScenes).where(eq(mediaScenes.mediaId, mediaId)).get();
/** One he took away is still in its row, for Undo. */
const recipeOf = (row: Pick<MediaScene, "recipe" | "state"> | undefined | null) => (row && row.state !== "none" ? row.recipe : null);

/** Null: it has no poster, so its page keeps the app's own look. */
export function titleLook(mediaId: number, ownAccent: string): TitleLook | null {
  const { colours, ground } = requireMedia(mediaId);
  const page = posterPage(colours, ground, ownAccent);
  if (!page) return null;
  // One from before a change of the rules leaves the colours.
  const parsed = sceneRecipe.safeParse(recipeOf(sceneRow(mediaId)));
  return { ...page, scene: parsed.success ? fitScene(parsed.data, page.ground).scene : null };
}

/** What its page's menu can do about it. Null: without a poster there's nothing to draw it from. */
export function titleBackground(mediaId: number): Background | null {
  if (!isGround(requireMedia(mediaId).ground)) return null;
  const row = sceneRow(mediaId);
  if (row?.state === "drawn" || row?.state === "kept") return row.state;
  return row?.state === "waiting" && (row.askedAt !== null || row.batchId !== null) ? "queued" : "none";
}

// Drawing -----------------------------------------------------------------------------------------

/** Whether a page can show a recipe, and what the app changes on it for that. */
function checkScene({ title, ground }: Pick<MediaItem, "title" | "ground">, recipe: SceneRecipe): string[] {
  if (!isGround(ground)) throw invalid(`“${title}” has no poster yet, so there's nothing to draw it from.`);
  const wrong = unseen(recipe, ground);
  if (wrong.length > 0) throw invalid(wrong.join(" "));
  return fitScene(recipe, ground).leftOut;
}

function writeScene(mediaId: number, values: Partial<typeof mediaScenes.$inferInsert>): void {
  const all = { ...values, updatedAt: new Date() };
  getDb().insert(mediaScenes).values({ mediaId, ...all }).onConflictDoUpdate({ target: mediaScenes.mediaId, set: all }).run();
}

export const sceneInput = z.strictObject({
  id,
  scene: sceneRecipe.nullable().describe("The recipe, or null for none: only the poster's colours."),
  keep: z.boolean().default(false).describe("Only when Egor has said it stays as it is: it's never drawn again by itself."),
});

/** Draws a title's scene in a chat, live at once. It isn't in a batch then, so it holds none up. Says what the app changed so that the page still reads. */
export function saveScene(input: z.input<typeof sceneInput>): { title: string; leftOut: string[] } {
  const { id: mediaId, scene: recipe, keep } = parseInput(sceneInput, input);
  const item = requireMedia(mediaId);
  const leftOut = recipe ? checkScene(item, recipe) : [];
  writeScene(mediaId, { recipe, state: recipe === null ? "none" : keep ? "kept" : "drawn", note: "", batchId: null, askedAt: null });
  queueScenes();
  return { title: item.title, leftOut };
}

/** A title as Claude gets it to draw. Its poster goes along as a picture, and nothing else of what TMDB said. */
export type SceneToDraw = { id: number; title: string; kind: MediaItem["kind"]; year: number | null; page: Ground | null; scene: SceneRecipe | null; note: string };

const toDraw = ({ id: mediaId, title, kind, year, ground }: Pick<MediaItem, "id" | "title" | "kind" | "year" | "ground">, row: MediaScene | undefined | null): SceneToDraw => ({
  id: mediaId, title, kind, year,
  page: isGround(ground) ? ground : null,
  scene: recipeOf(row),
  note: row?.note ?? "",
});

export function sceneToDraw(mediaId: number): SceneToDraw & { state: MediaScene["state"]; howTo: string } {
  const row = sceneRow(mediaId);
  return { ...toDraw(requireMedia(mediaId), row), state: row?.state ?? "waiting", howTo: SCENE_GUIDE };
}

/** Their posters' keys, each with what is said about the picture. */
export function posters(titles: readonly Pick<SceneToDraw, "id" | "title">[]): { key: string; caption: string }[] {
  if (titles.length === 0) return [];
  const keys = new Map(getDb().select({ id: mediaItems.id, key: mediaItems.coverKey }).from(mediaItems).where(inArray(mediaItems.id, titles.map((one) => one.id))).all().map((row) => [row.id, row.key]));
  return titles.flatMap(({ id: mediaId, title }) => {
    const key = keys.get(mediaId);
    return key ? [{ key, caption: `The poster of “${title}” (id ${mediaId}):` }] : [];
  });
}

// Batches -----------------------------------------------------------------------------------------

/** Claude closed one without drawing it: it's offered again after this long. */
const AGAIN_MS = 86_400_000;
type Waiting = { item: MediaItem; row: MediaScene | null };

/** Every title still to be drawn, in the order they come: what he asked for, what is new, what's under way, what's next in his collections, the rest. */
function waitingTitles(): Waiting[] {
  const db = getDb();
  const rows = db
    .select({ item: mediaItems, row: mediaScenes })
    .from(mediaItems)
    .leftJoin(mediaScenes, eq(mediaScenes.mediaId, mediaItems.id))
    .where(and(isLiveMedia, isNotNull(mediaItems.coverKey), isNotNull(mediaItems.ground), or(isNull(mediaScenes.mediaId), eq(mediaScenes.state, "waiting"))))
    .orderBy(asc(mediaItems.id))
    .all();
  if (rows.length === 0) return [];
  // New is what he added since the drawing began.
  const began = db.select({ at: mediaSceneBatches.createdAt }).from(mediaSceneBatches).orderBy(asc(mediaSceneBatches.id)).limit(1).get()?.at;
  const today = currentDay();
  const next = new Set(listCollections().flatMap(({ style, items, route }) => (style === "collection" ? [watchNext(items, route, today)?.item.id] : [])));
  const rank = ({ item, row }: Waiting) => (row?.askedAt ? 0 : began && item.createdAt > began ? 1 : item.status === "in_progress" ? 2 : next.has(item.id) ? 3 : 4);
  return rows
    .filter(({ item }) => isGround(item.ground))
    .sort((a, b) => rank(a) - rank(b) || (a.row?.askedAt?.getTime() ?? 0) - (b.row?.askedAt?.getTime() ?? 0) || a.item.id - b.item.id);
}

/** Those of a batch he hasn't answered yet. */
function unanswered(): MediaItem[] {
  return getDb()
    .select({ item: mediaItems })
    .from(mediaScenes)
    .innerJoin(mediaItems, eq(mediaItems.id, mediaScenes.mediaId))
    .where(and(isLiveMedia, isNotNull(mediaItems.ground), eq(mediaScenes.state, "drawn"), isNotNull(mediaScenes.batchId)))
    .orderBy(asc(mediaScenes.batchId), asc(mediaItems.id))
    .all()
    .map(({ item }) => item);
}

/**
 * Keeps the queue right: up to six titles in one job, and no more until he has answered the last six. One Claude hasn't read
 * yet is topped up. Called after every change here, and every minute for what changed elsewhere.
 */
export function queueScenes(now = new Date()): void {
  if (env.demo) return;
  getDb().transaction((tx) => {
    const waiting = waitingTitles();
    const inside = waiting.filter(({ row }) => row?.batchId != null);
    const batches = new Set(inside.map(({ row }) => row!.batchId!));
    // Every title of it was deleted, or drawn in a chat.
    const open = tx.select({ targetId: aiJobs.targetId }).from(aiJobs).where(and(eq(aiJobs.type, "draw_scenes"), inArray(aiJobs.status, OPEN_STATUSES))).all();
    for (const { targetId } of open) if (!batches.has(targetId)) dismissOpenJobs("media_scene_batches", targetId, "Nothing left to draw in it.");

    const put = (titles: Waiting[], batchId: number) => titles.forEach(({ item }) => writeScene(item.id, { state: "waiting", batchId }));
    const next = waiting.filter(({ row }) => row?.batchId == null);
    if (inside.length > 0) {
      const [batchId] = batches;
      const job = tx.select().from(aiJobs).where(and(eq(aiJobs.type, "draw_scenes"), eq(aiJobs.targetId, batchId))).orderBy(desc(aiJobs.id)).limit(1).get();
      if (job?.status === "queued") put(next.slice(0, Math.max(0, SCENE_BATCH - inside.length)), batchId);
      else if (job?.status !== "claimed" && (job?.doneAt?.getTime() ?? 0) < now.getTime() - AGAIN_MS) queueJobRow("draw_scenes", "media_scene_batches", batchId);
      return;
    }
    if (next.length === 0 || unanswered().length > 0) return;
    const { id: batchId } = tx.insert(mediaSceneBatches).values({}).returning().get();
    put(next.slice(0, SCENE_BATCH), batchId);
    queueJobRow("draw_scenes", "media_scene_batches", batchId);
  });
}

const inBatch = (batchId: number): Waiting[] => waitingTitles().filter(({ row }) => row?.batchId === batchId);

export type ScenesForJob = { howTo: string; titles: SceneToDraw[] };
export const scenesForJob = (batchId: number): ScenesForJob => ({ howTo: SCENE_GUIDE, titles: inBatch(batchId).map(({ item, row }) => toDraw(item, row)) });

const counted = (count: number) => (count === 1 ? "1 background" : `${count} backgrounds`);
/** "Draw 6 backgrounds: Arrival, Dune…", for the queue's rows. */
export function batchNames(batchIds: number[]): Map<number, string> {
  return new Map(batchIds.map((batchId) => {
    const titles = inBatch(batchId).map(({ item }) => item.title);
    return [batchId, `Draw ${counted(titles.length)}: ${titles.join(", ")}`];
  }));
}

/** What Claude answers with. Each recipe is checked by the service, so the tool needn't carry all of it. */
export const drawnScenes = z
  .array(z.strictObject({ id, scene: z.record(z.string(), z.unknown()).nullable().describe("The recipe as scenes.howTo has it, or null for only the poster's colours.") }))
  .min(1)
  .max(SCENE_BATCH);

/** Writes a whole batch, live at once. Call inside a transaction: all of them, or none. */
export function drawBatch(batchId: number, scenes: z.output<typeof drawnScenes>): string {
  const titles = new Map(inBatch(batchId).map(({ item }) => [item.id, item]));
  const given = new Set(scenes.map((one) => one.id));
  if (given.size < scenes.length) throw invalid("Send every title once.");
  const missing = [...titles.values()].filter((item) => !given.has(item.id));
  if (missing.length > 0) throw invalid(`Send one for every title. Missing: ${missing.map((item) => `“${item.title}” (${item.id})`).join(", ")}.`);
  for (const { id: mediaId, scene } of scenes) {
    const item = titles.get(mediaId);
    if (!item) throw conflict(`Title ${mediaId} isn't in this batch any more. Leave it out.`);
    const parsed = sceneRecipe.nullable().safeParse(scene);
    if (!parsed.success) {
      const [{ path, message }] = parsed.error.issues;
      throw invalid(`“${item.title}”: ${path.length > 0 ? `${path.join(".")}: ` : ""}${message}`);
    }
    if (parsed.data) {
      try {
        checkScene(item, parsed.data);
      } catch (error) {
        throw invalid(`“${item.title}”: ${(error as Error).message}`);
      }
    }
    // Without a recipe it's his to look at too: he may want one.
    writeScene(mediaId, { recipe: parsed.data, state: "drawn", note: "", askedAt: null });
  }
  return `Drew ${counted(scenes.length)}.`;
}

// His answers -------------------------------------------------------------------------------------

export const sceneAnswer = z.discriminatedUnion("answer", [
  z.strictObject({ answer: z.literal("keep") }),
  z.strictObject({ answer: z.literal("again"), note: oneLine(SCENE_NOTE_MAX).default("") }),
  z.strictObject({ answer: z.literal("none") }),
]);
export type SceneAnswer = z.input<typeof sceneAnswer>;

/** Keep, try again or just the gradient. Once the last of six has its answer, the next six go to the queue. */
export function answerScene(mediaId: number, input: SceneAnswer): void {
  const given = parseInput(sceneAnswer, input);
  requireMedia(mediaId);
  const row = sceneRow(mediaId);
  if (row?.state !== "drawn" && row?.state !== "kept") throw conflict("There's no background to answer for any more.");
  if (given.answer === "again") writeScene(mediaId, { state: "waiting", note: given.note, batchId: null, askedAt: new Date() });
  else writeScene(mediaId, { state: given.answer === "none" || row.recipe === null ? "none" : "kept" });
  queueScenes();
}

/** Takes back “just the gradient”. */
export function bringSceneBack(mediaId: number, state: "drawn" | "kept"): void {
  const row = sceneRow(mediaId);
  if (row?.state !== "none") throw conflict("There's nothing to bring back.");
  writeScene(mediaId, { state: row.recipe === null ? "drawn" : parseInput(z.enum(["drawn", "kept"]), state) });
}

/** He wants one for this title: it goes to the front of the next batch. */
export function askForScene(mediaId: number): void {
  const { title } = requireMedia(mediaId);
  const now = titleBackground(mediaId);
  if (now === null) throw invalid(`“${title}” has no poster yet, so there's nothing to draw it from.`);
  if (now === "drawn" || now === "kept") throw conflict("It has a background already.");
  if (now === "queued") return;
  writeScene(mediaId, { recipe: null, state: "waiting", note: "", batchId: null, askedAt: new Date() });
  queueScenes();
}

/** The ones to look at, on New backgrounds. */
export const newScenes = (): MediaItem[] => unanswered();
/** How many Claude has still to draw in the batch that's queued. */
export const scenesQueued = (): number => waitingTitles().filter(({ row }) => row?.batchId != null).length;
