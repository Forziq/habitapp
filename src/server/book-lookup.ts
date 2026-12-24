// Finding a book's author, year and cover in Open Library, a free public database without a key.
// Only what is typed in the "find" field is sent, and covers are kept in the app's own storage.
import { z } from "zod";
import { env } from "./env";
import { MAX_UPLOAD_BYTES } from "./media";
import { reportError } from "./report-error";

const TIMEOUT_MS = 8000;
const RESULTS = 6;

export type FoundBook = { externalId: string; title: string; author: string; year: number | null; coverId: number | null };

const answer = z.object({
  docs: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      author_name: z.array(z.string()).optional(),
      first_publish_year: z.number().int().optional(),
      cover_i: z.number().int().optional(),
    }),
  ),
});

/** null: the database can't be reached now, or is switched off. */
export async function findBooks(query: string): Promise<FoundBook[] | null> {
  if (!env.booksUrl) return null;
  const search = new URLSearchParams({ q: query, limit: String(RESULTS), fields: "key,title,author_name,first_publish_year,cover_i" });
  try {
    const response = await fetch(`${env.booksUrl}/search.json?${search}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" }, cache: "no-store" });
    if (!response.ok) throw new Error(`Open Library answered ${response.status}.`);
    return answer
      .parse(await response.json())
      .docs.filter(({ key }) => /^\/works\/OL\d+W$/.test(key))
      .map(({ key, title, author_name: authors, first_publish_year: year, cover_i: cover }) => ({
        externalId: key,
        title: title.slice(0, 200),
        author: (authors ?? []).slice(0, 2).join(", ").slice(0, 120),
        year: year ?? null,
        coverId: cover !== undefined && cover > 0 ? cover : null,
      }));
  } catch (error) {
    reportError("[books] looking up a book failed", error);
    return null;
  }
}

/** The cover's picture, or null when it can't be had: a book does without. */
export async function fetchCover(coverId: number): Promise<Buffer | null> {
  if (!env.booksUrl || !Number.isSafeInteger(coverId) || coverId <= 0) return null;
  try {
    const response = await fetch(`${env.bookCoversUrl}/b/id/${coverId}-L.jpg?default=false`, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!response.ok) return null;
    if (Number(response.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    reportError("[books] fetching a cover failed", error);
    return null;
  }
}
