// The words Brain is searched by (§12): written here after every change to an idea, a lesson or a memory.
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { brainItems } from "@/db/schema";
import { wordIndex, type Found } from "./word-index";

const index = wordIndex({
  words: "brain_fts",
  trigrams: "brain_trigrams",
  fields: [
    ["text", 1, "text"],
    ["note", 0.75, "note"],
    ["kind", 0.4, "kind"],
    ["source", 0.6, "source"],
  ],
});

export type FoundItem = Found<"text" | "note" | "kind" | "source">;

export const findItems = (queries: string[], limit?: number): FoundItem[] => index.find(queries, limit);

/** source: what it came from, in words, as it was called at the time. A draft isn't found until it's kept. */
export function indexItem(itemId: number, source: string): void {
  const item = getDb()
    .select({ text: brainItems.text, note: brainItems.note, kind: brainItems.kind })
    .from(brainItems)
    .where(and(eq(brainItems.id, itemId), eq(brainItems.draft, false), isNull(brainItems.deletedAt)))
    .get();
  index.write(itemId, item ? [item.text, item.note, item.kind, source] : null);
}
