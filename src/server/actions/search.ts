"use server";

import { requireUser } from "@/server/auth/session";
import { search, type SearchResults } from "@/server/services/search";

const MAX_LENGTH = 200;

/** Reads only, so unlike the other actions it doesn't refresh the screens. */
export async function searchAll(query: string): Promise<SearchResults> {
  await requireUser();
  return search(String(query).slice(0, MAX_LENGTH));
}
