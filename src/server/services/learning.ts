// The YouTube playlist Egor learns trading from: its videos, where he is, and what he took from each.
// Notes are lessons in Brain and rules are on the journal's list, so both are found and used where the others are.
import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { brainItems, learnMoments, learnPlaylists, learnVideos, tradingRules } from "@/db/schema";
import { brainHref } from "@/lib/brain";
import { clockOf, MOST_SECONDS, playlistIdOf, secondsOf, videoIdOf, watchUrl } from "@/lib/learning";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";
import { addBrainItem, brainText, deleteBrainItem } from "./brain";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { addListItem, archiveListItem } from "./trading";
import { name } from "./trading-shared";
import { id } from "./validation";

const REFRESH_MS = 24 * 3_600_000;
const RETRY_MS = 20 * 60_000;
const TIMEOUT_MS = 10_000;
/** YouTube's own, a page. */
const PAGE = 50;
export const MOST_VIDEOS = 500;
const TITLE_MAX = 200;
/** A video its owner took down stays in the list under one of these. */
const GONE = new Set(["Private video", "Deleted video"]);

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { playlistTriedAt?: number };

type Playlist = typeof learnPlaylists.$inferSelect;
export type LearnVideo = { id: number; youtubeId: string; title: string; position: number; watched: boolean; /** Opens it on YouTube, with the playlist. */ url: string };
/** A note at a moment of a video. at: seconds in. */
export type LearnMoment = { id: number; videoId: number; at: number; text: string };
export type LearnNote = { videoId: number; position: number; text: string; href: string };
export type Learning = {
  playlist: { id: number; youtubeId: string; title: string } | null;
  videos: LearnVideo[];
  /** The first he hasn't watched. Null when there's none left, or none has come in. */
  next: LearnVideo | null;
  watched: number;
  /** What he took from the videos, the latest first. */
  notes: LearnNote[];
  /** What he wrote down while watching, by video and moment. */
  moments: LearnMoment[];
  rules: { id: number; name: string }[];
  /** The server has a key, so the videos come in by themselves. */
  automatic: boolean;
};

const current = (): Playlist | undefined => getDb().select().from(learnPlaylists).orderBy(desc(learnPlaylists.chosenAt), desc(learnPlaylists.id)).get();

export function getLearning(): Learning {
  const db = getDb();
  const playlist = current();
  const rows = playlist ? db.select().from(learnVideos).where(and(eq(learnVideos.playlistId, playlist.id), eq(learnVideos.removed, false))).orderBy(asc(learnVideos.position)).all() : [];
  const videos = rows.map((row) => ({ id: row.id, youtubeId: row.youtubeId, title: row.title, position: row.position, watched: row.watchedAt !== null, url: watchUrl(row.youtubeId, playlist!.youtubeId) }));
  return {
    playlist: playlist ? { id: playlist.id, youtubeId: playlist.youtubeId, title: playlist.title } : null,
    videos,
    next: videos.find((video) => !video.watched) ?? null,
    watched: videos.filter((video) => video.watched).length,
    // Of every playlist he has been through.
    notes: db
      .select({ videoId: learnVideos.id, position: learnVideos.position, id: brainItems.id, kind: brainItems.kind, text: brainItems.text })
      .from(learnVideos)
      .innerJoin(brainItems, eq(brainItems.id, learnVideos.brainItemId))
      .where(isNull(brainItems.deletedAt))
      .orderBy(desc(brainItems.id))
      .all()
      .map(({ videoId, position, text, ...item }) => ({ videoId, position, text, href: brainHref(item) })),
    moments: momentsOf(videos.map((video) => video.id)),
    rules: db
      .selectDistinct({ id: tradingRules.id, name: tradingRules.name })
      .from(learnVideos)
      .innerJoin(tradingRules, eq(tradingRules.id, learnVideos.ruleId))
      .where(eq(tradingRules.archived, false))
      .orderBy(desc(tradingRules.id))
      .all(),
    automatic: env.youtubeKey !== null,
  };
}

function momentsOf(videoIds: number[]): LearnMoment[] {
  if (videoIds.length === 0) return [];
  return getDb()
    .select({ id: learnMoments.id, videoId: learnMoments.videoId, at: learnMoments.atSeconds, text: learnMoments.text })
    .from(learnMoments)
    .where(and(inArray(learnMoments.videoId, videoIds), isNull(learnMoments.deletedAt)))
    .orderBy(asc(learnMoments.videoId), asc(learnMoments.atSeconds), asc(learnMoments.id))
    .all();
}

/** A video's own page. Null: there's no such video. */
export function videoPage(videoId: number): { video: LearnVideo; learning: Learning; moments: LearnMoment[]; note: LearnNote | null; /** The one after it. */ after: LearnVideo | null } | null {
  const learning = getLearning();
  const video = learning.videos.find((one) => one.id === videoId);
  if (!video) return null;
  return { video, learning, moments: learning.moments.filter((one) => one.videoId === videoId), note: learning.notes.find((one) => one.videoId === videoId) ?? null, after: learning.videos.find((one) => one.position > video.position) ?? null };
}

// The playlist ----------------------------------------------------------------------------------------

type Found = { youtubeId: string; title: string };

/** Puts the videos in their order. What he watched stays watched, and one that left the playlist is only hidden. */
function saveVideos(playlistId: number, found: Found[], title?: string): void {
  const videos = [...new Map(found.map((video) => [video.youtubeId, video])).values()];
  getDb().transaction((tx) => {
    tx.update(learnVideos).set({ removed: true }).where(eq(learnVideos.playlistId, playlistId)).run();
    videos.forEach((video, i) => {
      const values = { title: video.title.slice(0, TITLE_MAX), position: i + 1, removed: false };
      tx.insert(learnVideos).values({ playlistId, youtubeId: video.youtubeId, ...values }).onConflictDoUpdate({ target: [learnVideos.playlistId, learnVideos.youtubeId], set: values }).run();
    });
    tx.update(learnPlaylists).set({ syncedAt: new Date(), ...(title && { title: title.slice(0, TITLE_MAX) }) }).where(eq(learnPlaylists.id, playlistId)).run();
  });
}

const link = z.string().trim().min(1, "Paste the playlist’s link.").max(500);

function choose(typed: string): Playlist {
  const youtubeId = playlistIdOf(typed);
  if (!youtubeId) throw invalid("That isn't a YouTube playlist's link. It has “list=” in it.");
  const chosenAt = new Date();
  return getDb().insert(learnPlaylists).values({ youtubeId, chosenAt }).onConflictDoUpdate({ target: learnPlaylists.youtubeId, set: { chosenAt } }).returning().get();
}

/** Egor's own choice in the app. With a key its videos are there when this is done. */
export async function choosePlaylist(typed: string): Promise<Learning> {
  const playlistId = playlistIdOf(parseInput(link, typed));
  // Looked up first, so a private playlist is refused before it's the one he's on.
  const found = playlistId && env.youtubeKey ? await askYouTube(playlistId) : null;
  const playlist = choose(typed);
  if (found) saveVideos(playlist.id, found.videos, found.title);
  return getLearning();
}

export const playlistInput = z.strictObject({
  link: link.describe("The playlist's link, or its id."),
  title: z.string().trim().max(TITLE_MAX).optional(),
  videos: z
    .array(z.strictObject({ video: z.string().trim().max(500).describe("The video's link or its id."), title: z.string().trim().min(1).max(TITLE_MAX) }))
    .max(MOST_VIDEOS)
    .optional()
    .describe("Every video of the playlist, in order. It replaces the list: what he has watched stays watched. Needed when automatic is false in get_learning."),
});

/** Claude's way: the videos come with it, or by themselves within a minute when the server has a key. */
export function setPlaylist(input: z.input<typeof playlistInput>): Learning {
  const { link: typed, title, videos } = parseInput(playlistInput, input);
  const found = videos?.map(({ video, title: videoTitle }) => {
    const youtubeId = videoIdOf(video);
    if (!youtubeId) throw invalid(`“${video}” isn't a YouTube video.`);
    return { youtubeId, title: videoTitle };
  });
  return getDb().transaction(() => {
    const playlist = choose(typed);
    if (found && found.length > 0) saveVideos(playlist.id, found, title);
    else if (title) getDb().update(learnPlaylists).set({ title }).where(eq(learnPlaylists.id, playlist.id)).run();
    if (!found && playlist.syncedAt === null) shared.playlistTriedAt = undefined;
    return getLearning();
  });
}

const listAnswer = z.object({ items: z.array(z.object({ snippet: z.object({ title: z.string() }) })) });
const itemsAnswer = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(z.object({ snippet: z.object({ title: z.string(), resourceId: z.object({ videoId: z.string() }) }) })),
});

/** Null: YouTube can't be reached now. A playlist that isn't there, or is private, throws. */
async function askYouTube(playlistId: string): Promise<{ title: string; videos: Found[] } | null> {
  const ask = async <T extends z.ZodType>(what: string, query: Record<string, string>, answer: T): Promise<z.output<T> | null> => {
    // The key goes in a header, so it's never part of an address.
    const response = await fetch(`${env.youtubeUrl}/${what}?${new URLSearchParams({ part: "snippet", ...query })}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json", "x-goog-api-key": env.youtubeKey! }, cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`YouTube answered ${response.status}.`);
    return answer.parse(await response.json());
  };
  try {
    const about = await ask("playlists", { id: playlistId }, listAnswer);
    if (!about?.items[0]) throw notFound("YouTube doesn't show that playlist. Set it to Unlisted or Public there.");
    const videos: Found[] = [];
    let pageToken: string | undefined;
    do {
      const page = await ask("playlistItems", { playlistId, maxResults: String(PAGE), ...(pageToken && { pageToken }) }, itemsAnswer);
      for (const { snippet } of page?.items ?? []) if (videoIdOf(snippet.resourceId.videoId) && !GONE.has(snippet.title)) videos.push({ youtubeId: snippet.resourceId.videoId, title: snippet.title });
      pageToken = page?.nextPageToken;
    } while (pageToken && videos.length < MOST_VIDEOS);
    return { title: about.items[0].snippet.title, videos };
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    reportError("[learning] reading the playlist failed", error);
    return null;
  }
}

/** Looks once a day for videos that were added. One that fails keeps the list as it is and waits a while. */
export async function refreshDuePlaylist(now = new Date()): Promise<void> {
  const playlist = env.youtubeKey ? current() : undefined;
  if (!playlist || (playlist.syncedAt && now.getTime() - playlist.syncedAt.getTime() < REFRESH_MS)) return;
  if (shared.playlistTriedAt && now.getTime() - shared.playlistTriedAt < RETRY_MS) return;
  shared.playlistTriedAt = now.getTime();
  // Gone or private by now: what's here still works.
  const found = await askYouTube(playlist.youtubeId).catch(() => null);
  if (found && found.videos.length > 0) saveVideos(playlist.id, found.videos, found.title);
}

// Watching ----------------------------------------------------------------------------------------------

export const finishInput = z.strictObject({
  id: id.describe("The video, from get_learning."),
  note: brainText.nullable().optional().describe("What he took from it, in his own words: one line. It's kept as a lesson in Brain. Never Claude's own."),
  rule: name.nullable().optional().describe("A rule he wants to try from now on. It goes on the list his futures and forex trades are marked by."),
});

function requireVideo(videoId: number): typeof learnVideos.$inferSelect {
  const row = getDb().select().from(learnVideos).where(eq(learnVideos.id, videoId)).get();
  if (!row) throw notFound("Unknown video.");
  return row;
}

/** What finishing a video made: Undo takes only that away again. */
export type Added = { note: boolean; /** It wasn't on the list before. */ rule: boolean };

/** Watched, with what he took from it. The next one is then the first he hasn't watched. */
export function finishVideo(input: z.input<typeof finishInput>): { learning: Learning; added: Added } {
  const { id: videoId, note, rule } = parseInput(finishInput, input);
  return getDb().transaction((tx) => {
    const video = requireVideo(videoId);
    const brainItemId = note ? addBrainItem({ kind: "lesson", text: note, note: `From video ${video.position}, “${video.title}”` }).id : video.brainItemId;
    const tried = rule ? ruleFor(rule) : null;
    const ruleId = tried?.id ?? video.ruleId;
    tx.update(learnVideos).set({ watchedAt: video.watchedAt ?? new Date(), brainItemId, ruleId }).where(eq(learnVideos.id, videoId)).run();
    return { learning: getLearning(), added: { note: !!note, rule: tried?.added ?? false } };
  });
}

/** The rule with this name, back on the list if it was archived. */
function ruleFor(ruleName: string): { id: number; added: boolean } {
  const known = getDb().select().from(tradingRules).all().find((one) => one.name.toLowerCase() === ruleName.toLowerCase());
  if (!known) return { id: addListItem({ kind: "rule", name: ruleName, side: "futures_forex" }).id, added: true };
  if (known.archived) archiveListItem("rule", known.id, false);
  return { id: known.id, added: known.archived };
}

/** Undo: not watched after all, and what that added goes too. */
export function undoFinish(videoId: number, input: Added): void {
  const added = parseInput(z.strictObject({ note: z.boolean(), rule: z.boolean() }), input);
  getDb().transaction((tx) => {
    const { brainItemId, ruleId } = requireVideo(videoId);
    if (added.note && brainItemId !== null) deleteBrainItem(brainItemId);
    if (added.rule && ruleId !== null) archiveListItem("rule", ruleId, true);
    tx.update(learnVideos).set({ watchedAt: null, ...(added.note && { brainItemId: null }), ...(added.rule && { ruleId: null }) }).where(eq(learnVideos.id, videoId)).run();
  });
}

export const momentInput = z.strictObject({
  id: id.describe("The video, from get_learning."),
  at: z
    .union([z.number().int().min(0).max(MOST_SECONDS), z.string()])
    .transform((value, ctx) => {
      const seconds = typeof value === "number" ? value : secondsOf(value);
      if (seconds !== null) return seconds;
      ctx.addIssue({ code: "custom", message: "Write the time as 4:07." });
      return z.NEVER;
    })
    .describe('How far into the video: seconds, or "4:07".'),
  text: z.string().trim().min(1, "Write the note first.").max(500).describe("In Egor's own words. Never Claude's."),
});

/** A note at a moment of a video. */
export function addMoment(input: z.input<typeof momentInput>): { video: LearnVideo; moment: LearnMoment; label: string } {
  const { id: videoId, at, text } = parseInput(momentInput, input);
  const row = getDb().insert(learnMoments).values({ videoId: requireVideo(videoId).id, atSeconds: at, text }).returning().get();
  const video = getLearning().videos.find((one) => one.id === videoId);
  if (!video) throw notFound("That video isn't in the playlist now.");
  return { video, moment: { id: row.id, videoId, at, text }, label: clockOf(at) };
}

/** Takes one off, or puts it back. */
export function removeMoment(momentId: number, removed = true): void {
  if (getDb().update(learnMoments).set({ deletedAt: removed ? new Date() : null }).where(eq(learnMoments.id, momentId)).run().changes === 0) throw notFound("Unknown note.");
}

/** "I'm here": everything before it is watched, and it's the next one. For a playlist he had started already. */
export function startFrom(videoId: number): void {
  const { playlistId, position } = requireVideo(videoId);
  getDb().transaction((tx) => {
    const before = and(eq(learnVideos.playlistId, playlistId), lt(learnVideos.position, position), eq(learnVideos.removed, false));
    tx.update(learnVideos).set({ watchedAt: new Date() }).where(and(before, isNull(learnVideos.watchedAt))).run();
    tx.update(learnVideos).set({ watchedAt: null }).where(eq(learnVideos.id, videoId)).run();
  });
}

/** Ticks one on or off in the list, without a note. */
export function setWatched(videoId: number, watched: boolean): void {
  requireVideo(videoId);
  getDb().update(learnVideos).set({ watchedAt: watched ? new Date() : null }).where(eq(learnVideos.id, videoId)).run();
}

/** The picture of a video, from YouTube's own servers. Null: it isn't one of his, or can't be had now. */
export async function videoPicture(videoId: number): Promise<ArrayBuffer | null> {
  const row = getDb().select({ youtubeId: learnVideos.youtubeId }).from(learnVideos).where(eq(learnVideos.id, videoId)).get();
  if (!row || env.demo) return null;
  try {
    const response = await fetch(`${env.youtubeImagesUrl}/vi/${row.youtubeId}/hqdefault.jpg`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/jpeg")) return null;
    return await response.arrayBuffer();
  } catch (error) {
    reportError("[learning] fetching a picture failed", error);
    return null;
  }
}
