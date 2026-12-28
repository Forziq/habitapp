import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, mediaItems, mediaScenes } from "@/db/schema";
import { groundOf } from "@/lib/poster-ground";
import { sceneRecipe, type SceneRecipe } from "@/lib/scene";
import { addMedia, setCover, updateMedia } from "@/server/services/media-items";
import { saveScene, titleLook } from "@/server/services/media-scenes";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const ACCENT = "#0369a1";
const RAIN = { light: "top", details: [{ what: "rain", shape: "drop", colours: ["#dcecef"], amount: 0.5, size: 0.5, lean: 100, spread: 4, move: "fall" }] };
const call = async (client: Awaited<ReturnType<typeof mcpClient>>, name: string, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text: string }[])[0].text;
  return result.isError ? text : JSON.parse(text);
};

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
  vi.stubEnv("APP_URL", "https://example.org");
});

function film(withPoster = true): number {
  const { id } = addMedia({ kind: "film", title: "The Ninth Wave", year: 2021 });
  if (withPoster) setCover(id, { key: "cover/00000000-0000-0000-0000-000000000000", colours: ["#4fb3bf"], ground: groundOf(["#9db4bd", "#8fa6b0", "#6f8a95", "#4d6b77", "#31505c", "#1b2f3a", "#101820"]) });
  return id;
}
const row = (mediaId: number) => getDb().select().from(mediaScenes).where(eq(mediaScenes.mediaId, mediaId)).get();
const scene = (mediaId: number): SceneRecipe | null => titleLook(mediaId, ACCENT)!.scene;

describe("a title's scene", () => {
  it("is drawn by Claude, live at once, changed and taken away again", async () => {
    const id = film();
    expect(scene(id)).toBeNull();
    const client = await mcpClient(newToken("write"));
    expect(await call(client, "save_title_scene", { id, scene: RAIN })).toEqual({ id, title: "The Ninth Wave", page: `https://example.org/brain/media/${id}`, changed: [] });
    expect(scene(id)).toEqual(sceneRecipe.parse(RAIN));
    expect(row(id)!.state).toBe("drawn");
    await call(client, "save_title_scene", { id, scene: { ...RAIN, light: "left" }, keep: true });
    expect([scene(id)!.light, row(id)!.state]).toEqual(["left", "kept"]);
    await call(client, "save_title_scene", { id, scene: null });
    expect([scene(id), row(id)!.state]).toEqual([null, "none"]);
    expect(getDb().select().from(activityLog).all().map(({ summary }) => summary)).toEqual(["Drew the background of “The Ninth Wave”", "Drew the background of “The Ninth Wave”", "Took away the background of “The Ninth Wave”"]);
  });

  it("is refused with the reason", async () => {
    const [id, bare] = [film(), addMedia({ kind: "film", title: "Saltglass" }).id];
    const client = await mcpClient(newToken("write"));
    const refused = async (over: object, reason: string | RegExp, mediaId = id) => expect(await call(client, "save_title_scene", { id: mediaId, scene: { ...RAIN, ...over } })).toMatch(reason);
    await refused({ details: [{ ...RAIN.details[0], shape: "logo" }] }, /shape is one of flake/);
    await refused({ details: [{ ...RAIN.details[0], move: "explode" }] }, /details\.0\.move.*sway/);
    await refused({ details: [{ ...RAIN.details[0], amount: 3 }] }, /details\.0\.amount.*1/);
    const night = addMedia({ kind: "film", title: "Night" }).id;
    setCover(night, { key: "cover/00000000-0000-0000-0000-000000000000", colours: [], ground: groundOf(Array<string>(7).fill("#101820")) });
    await refused({ details: [{ ...RAIN.details[0], colours: ["#141c24"] }] }, /#141c24 \(rain\) can't be seen on this page/, night);
    await refused({}, /has no poster yet/, bare);
    expect(row(id)).toBeUndefined();
  });

  it("says what the app changed so that the page reads", () => {
    const id = film();
    const { leftOut } = saveScene({ id, scene: { light: "top", backdrop: [{ what: "a white hill", colour: "#ffffff", strength: 0.5, points: [[0, 0.8], [0.5, 0.6], [1, 0.8]] }] } });
    expect(leftOut).toEqual([expect.stringMatching(/^a white hill: #ffffff became #[0-9a-f]{6}/)]);
  });

  it("goes when the title turns out to be another one, and waits again", () => {
    const id = film();
    updateMedia(id, { externalId: "tmdb:movie:1" });
    saveScene({ id, scene: RAIN as never, keep: true });
    updateMedia(id, { status: "done" });
    expect(row(id)!.state).toBe("kept");
    updateMedia(id, { externalId: "tmdb:movie:2" });
    expect(row(id)).toMatchObject({ recipe: null, state: "waiting" });
  });

  it("leaves the colours when its recipe can't be drawn, and the app's look without a poster", () => {
    const id = film();
    getDb().insert(mediaScenes).values({ mediaId: id, recipe: { light: "nowhere" } as never, state: "drawn", updatedAt: new Date() }).run();
    expect(titleLook(id, ACCENT)).toMatchObject({ scene: null, ground: { side: "dark" } });
    getDb().update(mediaItems).set({ ground: null }).run();
    expect(titleLook(id, ACCENT)).toBeNull();
  });

  it("answers over REST, and a read token can't draw", async () => {
    const id = film();
    expect((await rest("PUT", `/media/${id}/scene`, { token: newToken("write"), body: { scene: RAIN } })).body).toMatchObject({ title: "The Ninth Wave" });
    expect((await rest("PUT", `/media/${id}/scene`, { token: newToken("read"), body: { scene: null } })).status).toBe(403);
  });
});
