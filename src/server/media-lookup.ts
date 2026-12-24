// Finding a title's details and cover in free public databases without a key: Open Library for books,
// TVmaze for shows, Wikipedia for films and games.
// Only what is typed in the "find" field is sent, and covers are kept in the app's own storage.
import { z } from "zod";
import type { MediaKind } from "@/lib/media";
import { env } from "./env";
import { MAX_UPLOAD_BYTES } from "./media";
import { reportError } from "./report-error";

const TIMEOUT_MS = 8000;
const RETRY_MS = 1000;
const RESULTS = 6;
/** Wikipedia turns requests without a name away. */
const HEADERS = { accept: "application/json", "user-agent": "media-lookup/1.0" };

/** `cover` is the address of its picture. */
export type FoundMedia = { externalId: string; title: string; creator: string; year: number | null; cover: string | null };

const clean = (found: FoundMedia): FoundMedia => ({ ...found, title: found.title.slice(0, 200), creator: found.creator.slice(0, 120) });

/** Asked too often, it's asked once more a moment later. */
async function ask<T extends z.ZodType>(url: string, answer: T): Promise<z.output<T>> {
  const get = () => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: HEADERS, cache: "no-store" });
  let response = await get();
  if (response.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    response = await get();
  }
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}.`);
  return answer.parse(await response.json());
}

// Books -------------------------------------------------------------------------------------------

const booksAnswer = z.object({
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

async function findBooks(base: string, query: string): Promise<FoundMedia[]> {
  const search = new URLSearchParams({ q: query, limit: String(RESULTS), fields: "key,title,author_name,first_publish_year,cover_i" });
  const { docs } = await ask(`${base}/search.json?${search}`, booksAnswer);
  return docs
    .filter(({ key }) => /^\/works\/OL\d+W$/.test(key))
    .map(({ key, title, author_name: authors, first_publish_year: year, cover_i: cover }) => ({
      externalId: key,
      title,
      creator: (authors ?? []).slice(0, 2).join(", "),
      year: year ?? null,
      cover: cover !== undefined && cover > 0 ? `${env.bookCoversUrl}/b/id/${cover}-L.jpg?default=false` : null,
    }));
}

// Shows -------------------------------------------------------------------------------------------

const channel = z.object({ name: z.string() }).nullish();
const showsAnswer = z.array(
  z.object({
    show: z.object({ id: z.number().int(), name: z.string(), premiered: z.string().nullish(), network: channel, webChannel: channel, image: z.object({ original: z.string() }).nullish() }),
  }),
);

async function findShows(base: string, query: string): Promise<FoundMedia[]> {
  const found = await ask(`${base}/search/shows?${new URLSearchParams({ q: query })}`, showsAnswer);
  return found.slice(0, RESULTS).map(({ show }) => ({
    externalId: `tvmaze:${show.id}`,
    title: show.name,
    creator: (show.network ?? show.webChannel)?.name ?? "",
    year: Number(show.premiered?.slice(0, 4)) || null,
    cover: show.image?.original ?? null,
  }));
}

// Films and games ---------------------------------------------------------------------------------

const wikipediaAnswer = z.object({
  query: z
    .object({
      pages: z.array(
        z.object({
          pageid: z.number().int(),
          index: z.number(),
          title: z.string(),
          description: z.string().optional(),
          extract: z.string().optional(),
          thumbnail: z.object({ source: z.string() }).optional(),
        }),
      ),
    })
    .optional(),
});

/** What an article's short description says when it is about the title itself, and when it is about something near it. */
const ABOUT = { film: /\bfilm\b/i, game: /\bvideo game\b/i };
const NEAR = /\b(series|franchise|soundtracks?|albums?|score|songs?|music|characters?|protagonist|awards?|ceremony|director|producer|actor|actress|studio|company|designer|developer|programmer|publisher|festival|short films|community|mod|mods)\b/i;

/** Names after "directed by" or "developed by": words with a capital, and the small ones between them. */
const NAME = String.raw`(?:(?:\p{Lu}\.)+|[\p{Lu}\d][\p{L}\d'’-]*)`;
const NAMES = String.raw`(${NAME}(?:,? (?:(?:and|of|de|del|della|von|van|der|la|di|da|le) )*${NAME})*)`;
/** "the Swedish company", "Australian independent development studio": what may stand before the name. */
const TITLE = String.raw`(?:(?:the )?(?:\p{Lu}\p{L}+ )?(?:\p{Ll}+ ){0,3}(?:studio|company|developers?|team|director|filmmaker) )?`;
const MADE_BY = { film: new RegExp(String.raw`\bdirected by ${TITLE}${NAMES}`, "u"), game: new RegExp(String.raw`\bdeveloped (?:and published )?by ${TITLE}${NAMES}`, "u") };

async function findArticles(base: string, kind: "film" | "game", query: string): Promise<FoundMedia[]> {
  const search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: `${query} ${kind === "film" ? "film" : "video game"}`,
    gsrlimit: "12",
    prop: "pageimages|description|extracts",
    piprop: "thumbnail",
    pithumbsize: "500",
    pilicense: "any",
    exintro: "1",
    explaintext: "1",
    exchars: "700",
    exlimit: "max",
  });
  const { query: found } = await ask(`${base}/w/api.php?${search}`, wikipediaAnswer);
  return (found?.pages ?? [])
    .filter(({ description = "" }) => ABOUT[kind].test(description) && !NEAR.test(description))
    .sort((a, b) => a.index - b.index)
    .slice(0, RESULTS)
    .map(({ pageid, title, description = "", extract = "", thumbnail }) => ({
      externalId: `wikipedia:${pageid}`,
      title: title.replace(/ \([^()]*\)$/, ""),
      creator: extract.match(MADE_BY[kind])?.[1] ?? "",
      year: Number(description.match(/\b(?:18|19|20)\d\d\b/)?.[0] ?? extract.match(/\bis an? (\d{4})\b/)?.[1]) || null,
      cover: thumbnail?.source ?? null,
    }));
}

// -------------------------------------------------------------------------------------------------

function lookUp(kind: MediaKind, query: string): Promise<FoundMedia[]> | null {
  if (kind === "book") return env.booksUrl ? findBooks(env.booksUrl, query) : null;
  if (kind === "show") return env.showsUrl ? findShows(env.showsUrl, query) : null;
  return env.wikipediaUrl ? findArticles(env.wikipediaUrl, kind, query) : null;
}

/** null: the database can't be reached now, or is switched off. */
export async function findMedia(kind: MediaKind, query: string): Promise<FoundMedia[] | null> {
  try {
    return (await lookUp(kind, query))?.map(clean) ?? null;
  } catch (error) {
    reportError(`[media] looking up a ${kind} failed`, error);
    return null;
  }
}

/** The places covers come from. The address comes back from the browser, so nothing else is ever fetched. */
function isCoverAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const homes = ["https://upload.wikimedia.org", "https://thumb.wikimedia.org", "https://static.tvmaze.com", env.bookCoversUrl, env.showsUrl, env.wikipediaUrl];
  return homes.some((home) => home !== null && URL.canParse(home) && new URL(home).origin === new URL(address).origin);
}

/** The cover's picture, or null when it can't be had: a title does without. */
export async function fetchCover(address: string): Promise<Buffer | null> {
  if (!isCoverAddress(address)) return null;
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": HEADERS["user-agent"] }, cache: "no-store" });
    if (!response.ok) return null;
    if (Number(response.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    reportError("[media] fetching a cover failed", error);
    return null;
  }
}
