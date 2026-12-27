// The categories Egor sorts his ideas into (Brain). He makes them, and an idea has one at most.
import { and, asc, eq, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { brainItems, ideaCategories, type IdeaCategory } from "@/db/schema";
import { TONES } from "@/lib/classes";
import { invalid, notFound, parseInput } from "./errors";
import { defined, idList } from "./validation";

export type CategoryView = Pick<IdeaCategory, "id" | "name" | "tone">;

const categoryInput = z.strictObject({
  name: z.string().trim().min(1, "Give the category a name.").max(40),
  tone: z.enum(TONES),
});
export type CategoryInput = z.input<typeof categoryInput>;

const isLive = isNull(ideaCategories.deletedAt);

/** In Egor's order. */
export function listIdeaCategories(): CategoryView[] {
  return getDb().select({ id: ideaCategories.id, name: ideaCategories.name, tone: ideaCategories.tone }).from(ideaCategories).where(isLive).orderBy(asc(ideaCategories.sortOrder), asc(ideaCategories.id)).all();
}

export function requireIdeaCategory(categoryId: number): CategoryView {
  const found = listIdeaCategories().find((one) => one.id === categoryId);
  if (!found) throw notFound("Unknown category.");
  return found;
}

/** One by its name, whatever its case. Claude picks from what there is and never makes one. */
export function ideaCategoryNamed(name: string): CategoryView {
  const all = listIdeaCategories();
  const found = all.find((one) => one.name.toLowerCase() === name.trim().toLowerCase());
  if (!found) throw invalid(all.length === 0 ? "There are no categories yet. Egor makes them in the app." : `Unknown category “${name.trim()}”. There are: ${all.map((one) => one.name).join(", ")}.`);
  return found;
}

function requireFreeName(name: string, except?: number): void {
  const taken = listIdeaCategories().find((one) => one.id !== except && one.name.toLowerCase() === name.toLowerCase());
  if (taken) throw invalid(`${taken.name} exists already.`);
}

export function createIdeaCategory(input: CategoryInput): CategoryView {
  const values = parseInput(categoryInput, input);
  requireFreeName(values.name);
  const db = getDb();
  const last = db.select({ value: max(ideaCategories.sortOrder) }).from(ideaCategories).get()?.value ?? 0;
  const { id, name, tone } = db.insert(ideaCategories).values({ ...values, sortOrder: last + 1, updatedAt: new Date() }).returning().get();
  return { id, name, tone };
}

export function updateIdeaCategory(categoryId: number, input: Partial<CategoryInput>): void {
  const values = defined(parseInput(categoryInput.partial(), input));
  requireIdeaCategory(categoryId);
  if (values.name !== undefined) requireFreeName(values.name, categoryId);
  getDb().update(ideaCategories).set({ ...values, updatedAt: new Date() }).where(eq(ideaCategories.id, categoryId)).run();
}

export function reorderIdeaCategories(ids: number[]): void {
  const order = parseInput(idList, ids);
  getDb().transaction((tx) => {
    order.forEach((categoryId, index) => tx.update(ideaCategories).set({ sortOrder: index + 1 }).where(eq(ideaCategories.id, categoryId)).run());
  });
}

/** Its ideas stay, and show without a category. They keep pointing at it, so Undo puts them back. */
export function deleteIdeaCategory(categoryId: number): void {
  requireIdeaCategory(categoryId);
  getDb().update(ideaCategories).set({ deletedAt: new Date() }).where(eq(ideaCategories.id, categoryId)).run();
}

export function restoreIdeaCategory(categoryId: number): void {
  const row = getDb().select().from(ideaCategories).where(eq(ideaCategories.id, categoryId)).get();
  if (!row) throw notFound("Unknown category.");
  requireFreeName(row.name, categoryId);
  getDb().update(ideaCategories).set({ deletedAt: null }).where(eq(ideaCategories.id, categoryId)).run();
}

/** Which category each idea is in. One whose category was deleted isn't there. */
export function categoriesOfIdeas(): Map<number, CategoryView> {
  const rows = getDb()
    .select({ itemId: brainItems.id, id: ideaCategories.id, name: ideaCategories.name, tone: ideaCategories.tone })
    .from(brainItems)
    .innerJoin(ideaCategories, and(eq(ideaCategories.id, brainItems.categoryId), isLive))
    .all();
  return new Map(rows.map(({ itemId, ...category }) => [itemId, category]));
}
