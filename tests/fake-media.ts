// Open Library, TVmaze and Wikipedia, as far as the app asks them: one search each and any cover. And YouTube: one playlist of 60 videos, two pages, one of them taken down.
import type { IncomingMessage, ServerResponse } from "node:http";
import sharp from "sharp";

const fakeBooks = {
  docs: [
    { key: "/works/OL17930368W", title: "Atomic Habits", author_name: ["James Clear"], first_publish_year: 2018, cover_i: 12539702 },
    { key: "/works/OL27965824W", title: "Atomic Habits Workbook", author_name: ["James Clear"], first_publish_year: 2024 },
  ],
};

const fakeCover = () => sharp({ create: { width: 200, height: 300, channels: 3, background: "#b45309" } }).jpeg().toBuffer();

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
  if (/^\/youtube\/playlist/.test(url)) response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(fakeYouTube(new URL(url, host))));
  else if (answer) response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(answer));
  else if (url.startsWith("/books/b/id/") || /^\/((tvmaze|wikipedia)\/cover|youtube\/vi\/)/.test(url)) response.writeHead(200, { "Content-Type": "image/jpeg" }).end(await fakeCover());
  else return false;
  return true;
}
