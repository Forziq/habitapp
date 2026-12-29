// Open Library, TVmaze, Wikipedia and TMDB, as far as the app asks them: a search each, TMDB's details and any cover. And YouTube: one playlist of 60 videos, two pages, one of them taken down.
import type { IncomingMessage, ServerResponse } from "node:http";
import sharp from "sharp";

const fakeBooks = {
  docs: [
    { key: "/works/OL17930368W", title: "Atomic Habits", author_name: ["James Clear"], first_publish_year: 2018, cover_i: 12539702 },
    { key: "/works/OL27965824W", title: "Atomic Habits Workbook", author_name: ["James Clear"], first_publish_year: 2024 },
  ],
};

export const fakeCover = () => sharp({ create: { width: 200, height: 300, channels: 3, background: "#b45309" } }).jpeg().toBuffer();

const fakeShows = (host: string) => [
  { show: { id: 44933, name: "Severance", premiered: "2022-02-18", network: null, webChannel: { name: "Apple TV" }, image: { original: `${host}/tvmaze/cover.jpg` } } },
];

export const fakeArticles = (host: string) => ({
  query: {
    pages: [
      { pageid: 2, index: 2, title: "Arrival (soundtrack)", description: "2016 soundtrack album", extract: "The soundtrack of the film." },
      { pageid: 43991244, index: 1, title: "Arrival (film)", description: "2016 American science fiction drama film", extract: "Arrival is a 2016 American science fiction drama film directed by Denis Villeneuve and written by Eric Heisserer.", thumbnail: { source: `${host}/wikipedia/cover.jpg` } },
      { pageid: 53391134, index: 3, title: "Hollow Knight", description: "2017 video game", extract: "Hollow Knight is a 2017 Metroidvania game developed and published by Australian independent development studio Team Cherry." },
    ],
  },
});

type FakeTitle = { id: number; title: string; date: string; poster?: string; crew?: { job: string; name: string }[]; runtime?: number; genres?: string[]; language?: string };
/** Arrival is a normal one, Plain Paper has no poster, two are called Echo, and an animation made in Japan makes a theme fill. */
const FILMS: FakeTitle[] = [
  { id: 329865, title: "Arrival", date: "2016-11-10", poster: "/arrival.jpg", crew: [{ job: "Writer", name: "Eric Heisserer" }, { job: "Director", name: "Denis Villeneuve" }], runtime: 116, genres: ["Drama", "Science Fiction", "Mystery"] },
  { id: 12, title: "First Tide", date: "2019-05-03", poster: "/tide.jpg", runtime: 118 },
  { id: 9, title: "The Arrival", date: "1996-05-31", poster: "/old.jpg", runtime: 115 },
  { id: 11, title: "Plain Paper", date: "2020-02-01", runtime: 0, genres: ["Horror"] },
  { id: 21, title: "Echo", date: "2019-03-01", poster: "/echo-one.jpg", runtime: 90 },
  { id: 22, title: "Echo", date: "2019-09-01", poster: "/echo-two.jpg", runtime: 101, genres: ["Horror"] },
  { id: 129, title: "Spirited Away", date: "2001-07-20", poster: "/spirited.jpg", runtime: 125, genres: ["Animation", "Family", "Fantasy"], language: "ja" },
];

/** What TMDB answers. A film called Refused is one time too many, and without a token there's nothing. */
export function fakeTmdb(url: URL, authorization: string | null | undefined): { status: number; body: object } {
  if (!authorization?.startsWith("Bearer ")) return { status: 401, body: { status_message: "Invalid API key." } };
  const path = url.pathname.replace(/^.*\/3\//, "/");
  const query = url.searchParams.get("query")?.toLowerCase() ?? "";
  if (query === "refused") return { status: 429, body: {} };
  if (path === "/search/movie") {
    const year = url.searchParams.get("primary_release_year");
    const found = FILMS.filter(({ title, date }) => title.toLowerCase().includes(query) && (!year || date.startsWith(year)));
    return { status: 200, body: { results: found.map(({ id, title, date, poster }) => ({ id, title, original_title: title, release_date: date, poster_path: poster ?? null })) } };
  }
  if (path === "/search/tv") return { status: 200, body: { results: "severance".includes(query) ? [{ id: 95396, name: "Severance", original_name: "Severance", first_air_date: "2022-02-17", poster_path: "/severance.jpg" }] : [] } };
  const film = FILMS.find(({ id }) => path === `/movie/${id}`);
  if (film) return { status: 200, body: { runtime: film.runtime, release_date: film.date, original_language: film.language ?? "en", genres: (film.genres ?? []).map((name) => ({ name })), poster_path: film.poster ?? null, backdrop_path: film.poster ? "/wide.jpg" : null, credits: { crew: film.crew ?? [] } } };
  if (path === "/tv/95396") return { status: 200, body: { first_air_date: "2022-02-17", networks: [{ name: "Apple TV" }], number_of_seasons: 2, number_of_episodes: 19, episode_run_time: [], last_episode_to_air: { runtime: 50 }, genres: [{ name: "Drama" }, { name: "Sci-Fi & Fantasy" }], original_language: "en", poster_path: "/severance.jpg", backdrop_path: null } };
  if (path === "/tv/95396/season/2") return { status: 200, body: { air_date: "2025-01-16", poster_path: "/severance-2.jpg", episodes: [{ runtime: 60 }, { runtime: 40 }, { runtime: null }] } };
  return { status: 404, body: {} };
}

export const FAKE_PLAYLIST = "PLexample-playlist";
export const fakeVideoId = (n: number) => `example-${String(n).padStart(3, "0")}`;

/** What YouTube's API answers, by the path after its address. Null: a playlist that isn't there. */
export function fakeYouTube(url: URL): object {
  const page = url.searchParams.get("pageToken") === "two" ? 1 : 0;
  if ((url.searchParams.get("id") ?? url.searchParams.get("playlistId")) !== FAKE_PLAYLIST) return { items: [] };
  if (url.pathname.endsWith("/playlists")) return { items: [{ snippet: { title: "Trading from the start" } }] };
  const items = Array.from({ length: 60 }, (_, i) => i + 1).map((n) => ({ snippet: { title: n === 3 ? "Private video" : `Lesson ${n}`, resourceId: { videoId: fakeVideoId(n) } } }));
  return { items: items.slice(page * 50, page * 50 + 50), ...(page === 0 && { nextPageToken: "two" }) };
}

/** Answers what is for one of them, and says whether it was. */
export async function serveMedia(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  const url = request.url ?? "";
  const host = `http://${request.headers.host}`;
  const answer = url.startsWith("/books/search.json") ? fakeBooks : url.startsWith("/tvmaze/search") ? fakeShows(host) : url.startsWith("/wikipedia/w/api.php") ? fakeArticles(host) : null;
  if (url.startsWith("/tmdb/3/")) {
    const { status, body } = fakeTmdb(new URL(url, host), request.headers.authorization);
    response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  } else if (/^\/youtube\/playlist/.test(url)) response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(fakeYouTube(new URL(url, host))));
  else if (answer) response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
  else if (url.startsWith("/books/b/id/") || url.startsWith("/tmdb/t/p/") || /^\/((tvmaze|wikipedia)\/cover|youtube\/vi\/)/.test(url)) response.writeHead(200, { "Content-Type": "image/jpeg" }).end(await fakeCover());
  else return false;
  return true;
}
