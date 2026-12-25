// The pictures in a task's notes. The next one of a repeating task shares their files, so a file goes with the last row that has it.
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { taskImages, tasks } from "@/db/schema";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { reportError } from "@/server/report-error";
import { invalid, notFound } from "./errors";

export const MAX_TASK_IMAGES = 20;

export type TaskImage = { id: number; key: string; width: number; height: number } & ImageLinks;

type StoredImage = Pick<TaskImage, "key" | "width" | "height">;

export function taskExists(taskId: number): boolean {
  return getDb().select({ deletedAt: tasks.deletedAt }).from(tasks).where(eq(tasks.id, taskId)).get()?.deletedAt === null;
}

const rowsOf = (taskIds: number[]) => getDb().select().from(taskImages).where(inArray(taskImages.taskId, taskIds)).orderBy(asc(taskImages.id)).all();

export function imagesOfTasks(taskIds: number[]): Map<number, TaskImage[]> {
  const found = new Map<number, TaskImage[]>();
  for (const { id, taskId, key, width, height } of rowsOf(taskIds)) found.set(taskId, [...(found.get(taskId) ?? []), { id, key, width, height, ...imageLinks(key) }]);
  return found;
}

export function addTaskImage(taskId: number, { key, width, height }: StoredImage): void {
  if (!taskExists(taskId)) throw notFound("Unknown task.");
  if (rowsOf([taskId]).length >= MAX_TASK_IMAGES) throw invalid(`Keep ${MAX_TASK_IMAGES} pictures at most on a task.`);
  getDb().insert(taskImages).values({ taskId, key, width, height }).run();
}

export function copyTaskImages(from: number, to: number): void {
  const copies = rowsOf([from]).map(({ key, width, height }) => ({ taskId: to, key, width, height }));
  if (copies.length > 0) getDb().insert(taskImages).values(copies).run();
}

export async function removeTaskImage(imageId: number): Promise<void> {
  const row = getDb().delete(taskImages).where(eq(taskImages.id, imageId)).returning({ key: taskImages.key }).get();
  if (!row) throw notFound("Unknown picture.");
  await forgetFiles([row.key]);
}

/** Deletes the files no task has any more. One left behind can't be reached and does no harm. */
export async function forgetFiles(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const used = new Set(getDb().select({ key: taskImages.key }).from(taskImages).where(inArray(taskImages.key, keys)).all().map((row) => row.key));
  try {
    // Loaded here only: it brings the image library along.
    const { removeImage } = await import("@/server/media");
    await Promise.all([...new Set(keys)].filter((key) => !used.has(key)).map(removeImage));
  } catch (error) {
    reportError("[media] delete failed", error);
  }
}
