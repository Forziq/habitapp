import { and, asc, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habits } from "@/db/schema";
import type { BrainKind } from "@/lib/brain";
import { searchBrain } from "./brain";
import { listLists } from "./lists";
import { searchMedia, type MediaView } from "./media-items";
import { searchPeople } from "./people";
import { searchPerfumes, type PerfumeView } from "./perfumes";
import { searchReading, type ReadingMatch } from "./reading";
import { listTasks } from "./tasks";

const LIMIT = 8;

export type SearchResults = {
  habits: { id: number; name: string }[];
  tasks: { id: number; title: string; listId: number; listName: string; dueDate: string | null }[];
  lists: { id: number; name: string; isInbox: boolean }[];
  books: { id: number; title: string; creator: string }[];
  /** Films, shows and games. */
  media: Pick<MediaView, "id" | "kind" | "title" | "creator">[];
  perfumes: Pick<PerfumeView, "id" | "title" | "house">[];
  reading: ReadingMatch[];
  /** detail: the line about them that matched, or who they are. */
  people: { id: number; name: string; detail: string }[];
  /** score: how well it fits, 0 to 100. */
  brain: { id: number; kind: BrainKind; text: string; score: number }[];
};

/** Active habits, open tasks (title and notes), lists, films, shows, games, perfumes, books and what was written about them, containing the text, whatever its case. People and what is in Brain are found by any word about them. */
export function search(text: string): SearchResults {
  const query = text.trim();
  if (query === "") return { habits: [], tasks: [], lists: [], books: [], media: [], perfumes: [], reading: [], people: [], brain: [] };
  return {
    habits: getDb()
      .select({ id: habits.id, name: habits.name })
      .from(habits)
      .where(and(isNull(habits.archivedAt), sql`instr(lower(${habits.name}), lower(${query})) > 0`))
      .orderBy(asc(habits.sortOrder), asc(habits.id))
      .limit(LIMIT)
      .all(),
    tasks: listTasks({ search: query, limit: LIMIT }).map(({ id, title, listId, listName, dueDate }) => ({ id, title, listId, listName, dueDate })),
    lists: listLists()
      .filter((list) => list.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, LIMIT)
      .map(({ id, name, isInbox }) => ({ id, name, isInbox })),
    media: searchMedia(query, LIMIT),
    perfumes: searchPerfumes(query, LIMIT),
    ...searchReading(query, LIMIT),
    people: searchPeople([query], LIMIT).map(({ id, name, group, description, matches }) => ({
      id,
      name,
      detail: matches.find(({ field }) => field === "fact" || field === "note")?.text ?? [group, description].filter(Boolean).join(" · "),
    })),
    brain: searchBrain([query], LIMIT).map(({ id, kind, text, score }) => ({ id, kind, text, score })),
  };
}
