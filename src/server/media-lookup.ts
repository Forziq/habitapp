// Finding a title's details and cover: TMDB for films and shows, Open Library for books, Wikipedia for games. Without a
// token for TMDB, or when it has nothing, shows come from TVmaze and films from Wikipedia, which need none.
// Only a title's name is sent, and pictures are kept in the app's own storage.
// TMDB's terms: nothing of it is kept over six months without asking again, and nothing of it goes to Claude.
import { z } from "zod";
import { plainTitle, seasonOf, type MediaKind } from "@/lib/media";
import { env } from "./env";
import { MAX_UPLOAD_BYTES } from "./media";
import { reportError } from "./report-error";

const TIMEOUT_MS = 8000;
const RETRY_MS = 1000;
const RESULTS = 6;
/** Wikipedia turns requests without a name away. */
const HEADERS = { accept: "application/json", "user-agent": "media-lookup/1.0" };

/** `cover` is the address of its picture, `also` its name in its own language. */
export type FoundMedia = { externalId: string; title: string; creator: string; year: number | null; cover: string | null; also?: string; pages?: number | null };

const clean = (found: FoundMedia): FoundMedia => ({ ...found, title: found.title.slice(0, 200), creator: found.creator.slice(0, 120) });

/** The database turned the question away. Never says what was asked, or with which key. */
export class LookupError extends Error {
  constructor(
    host: string,
    readonly status: number,
  ) {
    super(`${host} answered ${status}.`);
  }
}

/** Asked too often, it's asked once more a moment later. */
async function ask<T extends z.ZodType>(url: string, answer: T, headers: Record<string, string> = {}): Promise<z.output<T>> {
  const get = () => fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { ...HEADERS, ...headers }, cache: "no-store" });
  let response = await get();
  if (response.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    response = await get();
  }
  if (!response.ok) throw new LookupError(new URL(url).host, response.status);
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
      number_of_pages_median: z.number().int().positive().optional(),
    }),
  ),
});

async function findBooks(base: string, query: string): Promise<FoundMedia[]> {
  const search = new URLSearchParams({ q: query, limit: String(RESULTS), fields: "key,title,author_name,first_publish_year,cover_i,number_of_pages_median" });
  const { docs } = await ask(`${base}/search.json?${search}`, booksAnswer);
  return docs
    .filter(({ key }) => /^\/works\/OL\d+W$/.test(key))
    .map(({ key, title, author_name: authors, first_publish_year: year, cover_i: cover, number_of_pages_median: pages }) => ({
      externalId: key,
      title,
      creator: (authors ?? []).slice(0, 2).join(", "),
      year: year ?? null,
      cover: cover !== undefined && cover > 0 ? `${env.bookCoversUrl}/b/id/${cover}-L.jpg?default=false` : null,
      pages: pages ?? null,
    }));
}

// Films and shows, from TMDB ----------------------------------------------------------------------

const POSTER = "/t/p/w780";
const SMALL_POSTER = "/t/p/w185";
const WIDE = "/t/p/w1280";
const picture = (size: string, path: string | null | undefined) => (path ? `${env.tmdbImagesUrl}${size}${path}` : null);
const yearOf = (date: string | null | undefined) => Number(date?.slice(0, 4)) || null;
const dateOf = (date: string | null | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ? date! : null);

/** The token goes in a header, never in the address. */
const askTmdb = <T extends z.ZodType>(path: string, params: Record<string, string>, answer: T) =>
  ask(`${env.tmdbUrl}/3${path}?${new URLSearchParams({ language: "en-GB", ...params })}`, answer, { authorization: `Bearer ${env.tmdbToken}` });

const tmdbFilms = z.object({ results: z.array(z.object({ id: z.number().int(), title: z.string(), original_title: z.string().nullish(), release_date: z.string().nullish(), poster_path: z.string().nullish() })) });
const tmdbShows = z.object({ results: z.array(z.object({ id: z.number().int(), name: z.string(), original_name: z.string().nullish(), first_air_date: z.string().nullish(), poster_path: z.string().nullish() })) });

async function searchTmdb(kind: "film" | "show", query: string, year?: number): Promise<FoundMedia[]> {
  const params = { query, include_adult: "false" };
  if (kind === "film") {
    const { results } = await askTmdb("/search/movie", { ...params, ...(year && { primary_release_year: String(year) }) }, tmdbFilms);
    return results.map((film) => ({ externalId: `tmdb:movie:${film.id}`, title: film.title, also: film.original_title ?? undefined, creator: "", year: yearOf(film.release_date), cover: picture(POSTER, film.poster_path) }));
  }
  const { results } = await askTmdb("/search/tv", { ...params, ...(year && { first_air_date_year: String(year) }) }, tmdbShows);
  return results.map((show) => ({ externalId: `tmdb:tv:${show.id}`, title: show.name, also: show.original_name ?? undefined, creator: "", year: yearOf(show.first_air_date), cover: picture(POSTER, show.poster_path) }));
}

/** All TMDB says about one title. `minutes` is the whole of it. */
export type TitleDetails = {
  creator: string;
  year: number | null;
  cover: string | null;
  backdrop: string | null;
  minutes: number | null;
  seasons: number | null;
  episodes: number | null;
  releasedOn: string | null;
  genres: string[];
  language: string | null;
};

const genreNames = z.array(z.object({ name: z.string() })).default([]);
const about = { genres: genreNames, original_language: z.string().nullish(), poster_path: z.string().nullish(), backdrop_path: z.string().nullish() };
const tmdbFilm = z.object({ ...about, runtime: z.number().int().nullish(), release_date: z.string().nullish(), credits: z.object({ crew: z.array(z.object({ job: z.string(), name: z.string() })).default([]) }).optional() });
const tmdbShow = z.object({
  ...about,
  first_air_date: z.string().nullish(),
  networks: z.array(z.object({ name: z.string() })).default([]),
  number_of_seasons: z.number().int().nullish(),
  number_of_episodes: z.number().int().nullish(),
  episode_run_time: z.array(z.number().int()).default([]),
  last_episode_to_air: z.object({ runtime: z.number().int().nullish() }).nullish(),
});
const tmdbSeason = z.object({ air_date: z.string().nullish(), poster_path: z.string().nullish(), episodes: z.array(z.object({ runtime: z.number().int().nullish() })).default([]) });

/** Zero is how it says that it doesn't know. */
const known = (value: number | null | undefined) => value || null;

/** The details of "tmdb:movie:329865", or of one season of a show when the title names it. */
export async function titleDetails(externalId: string, title: string): Promise<TitleDetails> {
  const [, type, key] = externalId.split(":");
  if (type === "movie") {
    const film = await askTmdb(`/movie/${key}`, { append_to_response: "credits" }, tmdbFilm);
    const directors = (film.credits?.crew ?? []).filter(({ job }) => job === "Director").slice(0, 2);
    return {
      creator: directors.map(({ name }) => name).join(", ").slice(0, 120),
      year: yearOf(film.release_date),
      cover: picture(POSTER, film.poster_path),
      backdrop: picture(WIDE, film.backdrop_path),
      minutes: known(film.runtime),
      seasons: null,
      episodes: null,
      releasedOn: dateOf(film.release_date),
      genres: film.genres.map(({ name }) => name),
      language: film.original_language ?? null,
    };
  }
  const show = await askTmdb(`/tv/${key}`, {}, tmdbShow);
  const number = seasonOf(title)?.season;
  const season = number === undefined ? null : await askTmdb(`/tv/${key}/season/${number}`, {}, tmdbSeason);
  const each = known(show.episode_run_time[0]) ?? known(show.last_episode_to_air?.runtime);
  const episodes = season ? season.episodes.length : (show.number_of_episodes ?? 0);
  const whole = season ? season.episodes.reduce((sum, { runtime }) => sum + (runtime || each || 0), 0) : episodes * (each ?? 0);
  const from = season?.air_date || show.first_air_date;
  return {
    creator: show.networks.at(0)?.name.slice(0, 120) ?? "",
    year: yearOf(from),
    cover: picture(POSTER, season?.poster_path || show.poster_path),
    backdrop: picture(WIDE, show.backdrop_path),
    minutes: known(whole),
    seasons: season ? null : known(show.number_of_seasons),
    episodes: known(episodes),
    releasedOn: dateOf(from),
    genres: show.genres.map(({ name }) => name),
    language: show.original_language ?? null,
  };
}

// Shows, without TMDB -----------------------------------------------------------------------------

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

// Games, and films without TMDB -------------------------------------------------------------------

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

/** The databases that need no key. Null: switched off. */
function askOthers(kind: MediaKind, query: string): Promise<FoundMedia[]> | null {
  if (kind === "book") return env.booksUrl ? findBooks(env.booksUrl, query) : null;
  if (kind === "show") return env.showsUrl ? findShows(env.showsUrl, query) : null;
  return env.wikipediaUrl ? findArticles(env.wikipediaUrl, kind, query) : null;
}

const onTmdb = (kind: MediaKind): kind is "film" | "show" => env.tmdbToken !== null && (kind === "film" || kind === "show");

/** null: the database can't be reached now, or is switched off. */
export async function findMedia(kind: MediaKind, query: string): Promise<FoundMedia[] | null> {
  if (onTmdb(kind)) {
    try {
      const found = await searchTmdb(kind, seasonOf(query)?.show ?? query);
      if (found.length > 0) return found.slice(0, RESULTS).map(clean);
    } catch (error) {
      reportError(`[media] TMDB couldn't look up a ${kind}`, error);
    }
  }
  try {
    return (await askOthers(kind, query))?.map(clean) ?? null;
  } catch (error) {
    reportError(`[media] looking up a ${kind} failed`, error);
    return null;
  }
}

type Wanted = { kind: MediaKind; title: string; creator: string; year: number | null };

/** The one that is certainly meant: the same title and a year at most one off. Null when there are several, or none. */
export function certainMatch({ title, creator, year }: Wanted, found: readonly FoundMedia[]): FoundMedia | null {
  const season = seasonOf(title);
  const name = plainTitle(season?.show ?? title);
  const same = found.filter((one) => plainTitle(one.title) === name || (one.also !== undefined && plainTitle(one.also) === name));
  // A later season's year is its own, so its show has to have begun by then.
  const near = same.filter((one) => year === null || (one.year !== null && (season ? one.year <= year : Math.abs(one.year - year) <= 1)));
  // "The Arrival" passes for "Arrival" only when there is no "Arrival".
  const literal = near.filter((one) => one.title.toLowerCase() === (season?.show ?? title).toLowerCase());
  const inTime = literal.length > 0 ? literal : near;
  if (inTime.length <= 1) return inTime.at(0) ?? null;
  // Open Library has many books more than once: the same author makes them one.
  const maker = plainTitle(creator);
  const byMaker = maker === "" ? undefined : inTime.find((one) => plainTitle(one.creator).includes(maker));
  if (byMaker) return byMaker;
  const exact = inTime.filter((one) => one.year === year);
  return exact.length === 1 ? exact[0] : null;
}

/** Looks a title up without anyone watching. Throws when it was turned away. `match` is null when he has to say which. */
export async function identify(wanted: Wanted): Promise<{ match: FoundMedia | null; any: boolean }> {
  const { kind, title, creator, year } = wanted;
  let any = false;
  if (onTmdb(kind)) {
    const query = seasonOf(title)?.show ?? title;
    const found = await searchTmdb(kind, query);
    const match = certainMatch(wanted, found) ?? (year !== null && !seasonOf(title) ? certainMatch(wanted, await searchTmdb(kind, query, year)) : null);
    if (match) return { match, any: true };
    // Several films with one name are his to choose from: another database would only pick one of them.
    any = found.length > 0;
    if (any) return { match: null, any };
  }
  const others = (await askOthers(kind, kind === "book" ? `${title} ${creator}`.trim() : title)) ?? [];
  return { match: certainMatch(wanted, others), any: others.length > 0 };
}

/** The places covers come from. The address comes back from the browser, so nothing else is ever fetched. */
function isCoverAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const homes = ["https://upload.wikimedia.org", "https://thumb.wikimedia.org", "https://static.tvmaze.com", env.tmdbImagesUrl, env.bookCoversUrl, env.showsUrl, env.wikipediaUrl];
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

/** The same picture, small: for choosing between a few. */
export const smallCover = (address: string): string => address.replace(POSTER, SMALL_POSTER);
