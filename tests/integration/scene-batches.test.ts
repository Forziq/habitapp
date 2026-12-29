import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { aiJobs, mediaItems, mediaScenes } from "@/db/schema";
import { groundOf } from "@/lib/poster-ground";
import { storeImage } from "@/server/media";
import { completeJob, dismissJob, enqueueJob, getJob, listQueue } from "@/server/services/ai-queue";
import { createCollection } from "@/server/services/collections";
import { addMedia, deleteMedia, setCover, updateMedia } from "@/server/services/media-items";
import { answerScene, askForScene, bringSceneBack, newScenes, queueScenes, saveScene, titleBackground, titleLook } from "@/server/services/media-scenes";
import { fakeCover } from "../fake-media";
import { freshDb, mcpClient, newToken } from "./helpers";

const GROUND = groundOf(["#9db4bd", "#8fa6b0", "#6f8a95", "#4d6b77", "#31505c", "#1b2f3a", "#101820"]);
const DUST = { light: "top" as const, details: [{ what: "dust", shape: "dust" as const, colours: ["#eef4f6"], amount: 0.2, size: 0.3, move: "sway" as const }] };
let folder: string;

beforeEach(() => {
  freshDb();
  folder = mkdtempSync(path.join(os.tmpdir(), "scenes-"));
  vi.stubEnv("MEDIA_DIR", folder);
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
  vi.stubEnv("APP_URL", "https://example.org");
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function film(title: string, more: { poster?: boolean; key?: string; status?: "in_progress" } = {}): number {
  const { id } = addMedia({ kind: "film", title, status: more.status });
  if (more.poster !== false) setCover(id, { key: more.key ?? "cover/00000000-0000-0000-0000-000000000000", colours: [], ground: GROUND });
  return id;
}
const films = (count: number) => Array.from({ length: count }, (_, i) => film(`Film ${i + 1}`));
const jobs = () => listQueue().groups.find(({ type }) => type === "draw_scenes")?.jobs ?? [];
const drawnNext = () => getJob(jobs()[0].id).scenes!.titles.map(({ id }) => id);
const draw = () => {
  const [{ id }] = jobs();
  return completeJob({ id, scenes: getJob(id).scenes!.titles.map((title) => ({ id: title.id, scene: DUST })) });
};
const row = (mediaId: number) => getDb().select().from(mediaScenes).where(eq(mediaScenes.mediaId, mediaId)).get();

describe("six backgrounds at a time", () => {
  it("go to the queue in one job, and the next six wait until each has its answer", () => {
    const all = films(9);
    queueScenes();
    queueScenes();
    expect(jobs()).toMatchObject([{ status: "queued", summary: expect.stringMatching(/^Draw 6 backgrounds: Film 1, Film 2/) }]);
    expect(listQueue(["brain"]).total).toBe(0);
    expect(draw().job.result).toBe("Drew 6 backgrounds.");
    expect(newScenes().map(({ id }) => id)).toEqual(all.slice(0, 6));
    expect(titleLook(all[0], "#0369a1")!.scene!.details[0].what).toBe("dust");

    const [kept, again, none, ...rest] = all;
    answerScene(kept, { answer: "keep" });
    answerScene(again, { answer: "again", note: "  Rain, not dust " });
    answerScene(none, { answer: "none" });
    expect(all.slice(0, 3).map(titleBackground)).toEqual(["kept", "queued", "none"]);
    expect(titleLook(none, "#0369a1")!.scene).toBeNull();
    queueScenes();
    expect(jobs()).toEqual([]);
    for (const id of rest.slice(0, 3)) answerScene(id, { answer: "keep" });

    // The one tried again leads the next batch, with his line and what was there.
    expect(drawnNext()).toEqual([again, ...all.slice(6)]);
    const [first] = getJob(jobs()[0].id).scenes!.titles;
    expect(first).toMatchObject({ note: "Rain, not dust", scene: { details: [{ what: "dust" }] } });
    draw();
    expect(row(again)).toMatchObject({ state: "drawn", note: "", askedAt: null });
    // One that's kept is never drawn again by itself.
    for (const { id } of newScenes()) answerScene(id, { answer: "keep" });
    expect(jobs()).toEqual([]);
  });

  it("come in order: what he asked for, what's new, what's under way, what's next in a collection, the rest", () => {
    const old = films(6);
    queueScenes();
    draw();
    // Older than the first batch, though its poster came later.
    const [rest, second, first] = ["Rest", "Second", "First"].map((title) => film(title, { poster: false }));
    const watching = film("Watching", { status: "in_progress", poster: false });
    getDb().update(mediaItems).set({ createdAt: new Date(0) }).run();
    createCollection({ name: "Saga", style: "collection", mediaIds: [first, second] });
    const asked = film("Asked");
    const added = film("New");
    for (const id of [rest, second, first, watching]) setCover(id, { key: "cover/00000000-0000-0000-0000-000000000000", colours: [], ground: GROUND });
    askForScene(asked);
    for (const id of old) answerScene(id, { answer: "keep" });
    expect(drawnNext()).toEqual([asked, added, watching, first, rest, second]);
  });

  it("leave out what has no poster, was deleted or is drawn already, and top up a job nobody has read", () => {
    const [a, b] = films(2);
    film("No poster", { poster: false });
    saveScene({ id: a, scene: DUST, keep: true });
    queueScenes();
    expect(jobs()[0].summary).toBe("Draw 1 background: Film 2");
    const c = film("Later");
    queueScenes();
    expect(jobs()).toHaveLength(1);
    expect(drawnNext()).toEqual([c, b]);
    // Read by now, so it stays as Claude saw it.
    film("Latest");
    queueScenes();
    expect(drawnNext()).toEqual([c, b]);
    deleteMedia(b);
    saveScene({ id: c, scene: null });
    expect(getDb().select().from(aiJobs).all()).toMatchObject([{ status: "dismissed" }, { status: "queued" }]);
    expect(jobs()[0].summary).toBe("Draw 1 background: Latest");
  });

  it("are all saved or none, and a mistake is named by its title", () => {
    const [a, b] = films(2);
    queueScenes();
    const [{ id }] = jobs();
    const good = { id: a, scene: DUST };
    expect(() => completeJob({ id, scenes: [good] })).toThrow(`Missing: “Film 2” (${b})`);
    expect(() => completeJob({ id, scenes: [good, good] })).toThrow("once");
    expect(() => completeJob({ id, scenes: [good, { id: b, scene: { ...DUST, details: [{ ...DUST.details[0], shape: "logo" }] } }] })).toThrow(/“Film 2”: details\.0\.shape: A shape is one of/);
    expect(() => completeJob({ id, scenes: [good, { id: b, scene: DUST }, { id: 999, scene: null }] })).toThrow("999 isn't in this batch");
    expect(() => completeJob({ id })).toThrow("needs scenes");
    expect([row(a)!.state, row(b)!.state]).toEqual(["waiting", "waiting"]);
    // None is a fair answer, and his to look at as well.
    completeJob({ id, scenes: [good, { id: b, scene: null }] });
    expect(newScenes()).toHaveLength(2);
    answerScene(b, { answer: "keep" });
    expect(titleBackground(b)).toBe("none");
  });

  it("are offered again a day after Claude closed them without drawing", () => {
    films(1);
    queueScenes();
    dismissJob(jobs()[0].id, "No pictures came.");
    queueScenes();
    expect(jobs()).toEqual([]);
    queueScenes(new Date(Date.now() + 2 * 86_400_000));
    expect(jobs()).toHaveLength(1);
  });

  it("wait for nobody when a title was drawn in a chat", () => {
    const [chat] = films(2);
    saveScene({ id: chat, scene: DUST });
    expect(titleBackground(chat)).toBe("drawn");
    expect(newScenes()).toEqual([]);
    expect(jobs()).toHaveLength(1);
    answerScene(chat, { answer: "again", note: "More of it" });
    expect(drawnNext()[0]).toBe(chat);
  });

  it("can be queued by nobody when nothing is left in them", () => {
    expect(() => enqueueJob("draw_scenes", 1)).toThrow("Nothing is left");
  });
});

describe("what he does on a title's page", () => {
  it("takes a background away and brings it back", () => {
    const [id] = films(1);
    saveScene({ id, scene: DUST, keep: true });
    answerScene(id, { answer: "none" });
    expect(titleLook(id, "#0369a1")!.scene).toBeNull();
    bringSceneBack(id, "kept");
    expect([titleBackground(id), titleLook(id, "#0369a1")!.scene!.light]).toEqual(["kept", "top"]);
    expect(() => bringSceneBack(id, "kept")).toThrow("nothing to bring back");
  });

  it("asks for one, once, and only with a poster", () => {
    const bare = film("Bare", { poster: false });
    expect(titleBackground(bare)).toBeNull();
    expect(() => askForScene(bare)).toThrow("no poster yet");
    const [id] = films(1);
    saveScene({ id, scene: null });
    expect(titleBackground(id)).toBe("none");
    askForScene(id);
    askForScene(id);
    expect(titleBackground(id)).toBe("queued");
    expect(jobs()).toHaveLength(1);
    expect(() => answerScene(id, { answer: "keep" })).toThrow("no background to answer for");
  });

  it("loses its place in the batch when it turns out to be another title", () => {
    const [a, b] = films(2);
    updateMedia(a, { externalId: "tmdb:movie:1" });
    queueScenes();
    draw();
    updateMedia(a, { externalId: "tmdb:movie:2" });
    expect(newScenes().map(({ id }) => id)).toEqual([b]);
    answerScene(b, { answer: "keep" });
    expect(drawnNext()).toEqual([a]);
  });
});

describe("what Claude gets", () => {
  it("is every poster with its name in front, over the queue and for one title", async () => {
    const { key } = await storeImage("cover", Buffer.from(await fakeCover()));
    const [a, b] = [film("Tidewatch", { key }), film("Saltglass")];
    queueScenes();
    const client = await mcpClient(newToken("write"));
    const ask = async (name: string, args: object) => (await client.callTool({ name, arguments: { ...args } })).content as { type: string; text: string; mimeType?: string }[];
    const [job, ...pictures] = await ask("get_ai_job", { id: jobs()[0].id });
    expect(JSON.parse(job.text).scenes).toMatchObject({ howTo: expect.stringContaining("Shapes:"), titles: [{ id: a, title: "Tidewatch", page: { side: GROUND.side } }, { id: b }] });
    expect(pictures).toMatchObject([
      { type: "text", text: `The poster of “Tidewatch” (id ${a}):` },
      { type: "image", mimeType: "image/webp" },
      { type: "text", text: `The poster of “Saltglass” (id ${b}): it couldn't be loaded.` },
    ]);
    expect(job.text).not.toContain(key);
    const [one, , picture] = await ask("get_title_scene", { id: a });
    expect(JSON.parse(one.text)).toMatchObject({ state: "waiting", scene: null, note: "" });
    expect(picture.type).toBe("image");
  });
});
