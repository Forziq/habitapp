import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as upload } from "@/app/api/media/upload/route";
import { getDb } from "@/db/client";
import { taskImages } from "@/db/schema";
import { uploadUrl } from "@/server/media-links";
import { removeTaskImage } from "@/server/services/task-images";
import * as tasks from "@/server/services/tasks";
import { freshDb, newToken, rest } from "./helpers";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "habit-media-"));
  vi.stubEnv("MEDIA_DIR", folder);
  vi.stubEnv("MEDIA_ACCOUNT", "");
  vi.stubEnv("BACKUP_ACCOUNT", "");
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  vi.useFakeTimers({ now: new Date("2026-12-14T12:00:00Z"), toFake: ["Date"] });
  freshDb();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

async function send(taskId: number) {
  const body = await sharp({ create: { width: 60, height: 30, channels: 3, background: "#224466" } }).png().toBuffer();
  return upload(new Request(`http://localhost${uploadUrl({ kind: "task", taskId })}`, { method: "POST", body: new Uint8Array(body) }));
}
const stored = (key: string) => existsSync(path.join(folder, key, "full.webp"));

describe("pictures in a task's notes", () => {
  it("come with the task, and go with their file", async () => {
    const { id } = tasks.createTask({ title: "Fix the shelf" });
    expect((await send(id)).status).toBe(200);
    const [image] = tasks.requireTaskItem(id).images;
    expect(image).toMatchObject({ width: 60, height: 30, key: expect.stringMatching(/^task\//), thumb: expect.stringContaining("sig=") });
    expect(stored(image.key)).toBe(true);
    const { body } = await rest("GET", "/tasks", { token: newToken("read") });
    expect(body.tasks[0].images).toHaveLength(1);
    await removeTaskImage(image.id);
    expect(tasks.requireTaskItem(id).images).toEqual([]);
    expect(stored(image.key)).toBe(false);
    await expect(removeTaskImage(image.id)).rejects.toThrow("Unknown picture");
  });

  it("are refused for a task that's gone, and past twenty", async () => {
    const { id } = tasks.createTask({ title: "Fix the shelf" });
    getDb().insert(taskImages).values(Array.from({ length: 20 }, (_, i) => ({ taskId: id, key: `task/${i}`, width: 1, height: 1 }))).run();
    expect(await (await send(id)).json()).toEqual({ error: "Keep 20 pictures at most on a task." });
    tasks.deleteTask(id);
    expect((await send(id)).status).toBe(404);
  });

  it("carry on to the next one of a repeating task, which keeps the file when the first lets go", async () => {
    const { id } = tasks.createTask({ title: "Water plants", dueDate: "2026-12-14", recurrence: { type: "daily" } });
    await send(id);
    const [first] = tasks.requireTaskItem(id).images;
    const { next } = tasks.completeTask(id);
    expect(next!.images).toMatchObject([{ key: first.key }]);
    await removeTaskImage(first.id);
    expect(stored(first.key)).toBe(true);
    await removeTaskImage(next!.images[0].id);
    expect(stored(first.key)).toBe(false);
  });

  it("are deleted for good with their task, after its thirty days", async () => {
    const { id } = tasks.createTask({ title: "Old" });
    await send(id);
    const [{ key }] = tasks.requireTaskItem(id).images;
    tasks.deleteTask(id);
    expect(stored(key)).toBe(true);
    vi.setSystemTime(Date.now() + tasks.DELETED_TASK_TTL_MS + 1000);
    tasks.deleteTask(tasks.createTask({ title: "Another" }).id);
    expect(getDb().select().from(taskImages).all()).toEqual([]);
    await vi.waitFor(() => expect(stored(key)).toBe(false));
  });
});
