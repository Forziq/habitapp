import { and, asc, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { habits } from "@/db/schema";
import { listLists } from "./lists";
import { searchReading, type ReadingMatch } from "./reading";
import { listTasks } from "./tasks";

const LIMIT = 8;

export type SearchResults = {
  habits: { id: number; name: string }[];
  tasks: { id: number; title: string; listId: number; listName: string; dueDate: string | null }[];
  lists: { id: number; name: string; isInbox: boolean }[];
  books: { id: number; title: string; author: string }[];
  reading: ReadingMatch[];
};

/** Active habits, open tasks (title and notes), lists, books and what was written about them, containing the text, whatever its case. */
export function search(text: string): SearchResults {
  const query = text.trim();
  if (query === "") return { habits: [], tasks: [], lists: [], books: [], reading: [] };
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
    ...searchReading(query, LIMIT),
  };
}
