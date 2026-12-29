import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, mediaItems } from "@/db/schema";
import { mediaSource } from "@/lib/media";
import { fetchCover, findMedia } from "@/server/media-lookup";
import { mediaShelf } from "@/server/services/books";
import { createCollection, fillThemes, getCollection } from "@/server/services/collections";
import { createHabit } from "@/server/services/habits";
import { addMedia, deleteMedia, listMedia, mediaItem, mediaStats, restoreMedia, updateMedia } from "@/server/services/media-items";
import { getBook, logReading } from "@/server/services/reading";
import { search } from "@/server/services/search";
import { fakeArticles } from "../fake-media";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const TODAY = "2026-12-16";

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T20:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));

describe("films, shows and games", () => {
  it("go from the backlog to done, with the dates that follow", () => {
    const film = addMedia({ kind: "film", title: "Arrival", creator: "Denis Villeneuve", year: 2016 });
    expect(film).toMatchObject({ kind: "film", status: "backlog", startedOn: null, finishedOn: null, rating: null });
    expect(updateMedia(film.id, { status: "done" })).toMatchObject({ startedOn: null, finishedOn: TODAY });
    expect(updateMedia(film.id, { rating: 5, take: " Time   is a circle " })).toMatchObject({ rating: 5, take: "Time is a circle", finishedOn: TODAY });
    expect(updateMedia(film.id, { rating: null }).rating).toBeNull();
    expect(() => updateMedia(film.id, { rating: 6 })).toThrow();
    expect(() => updateMedia(film.id, {})).toThrow("Nothing to change.");
  });

  it("holds a title once a kind, but lets a remake in", () => {
    addMedia({ kind: "film", title: "Dune", year: 1984 });
    expect(addMedia({ kind: "film", title: "Dune", year: 2021 }).year).toBe(2021);
    expect(addMedia({ kind: "book", title: "Dune" }).kind).toBe("book");
    expect(() => addMedia({ kind: "film", title: "dune", year: 2021 })).toThrow("here already");
    expect(() => addMedia({ kind: "film", title: "Dune" })).toThrow("here already");
  });

  it("puts what he touched last first, a book by the day he wrote about it", () => {
    const [film, show, book, game] = (["film", "show", "book", "game"] as const).map((kind) => addMedia({ kind, title: kind }));
    updateMedia(film.id, { status: "done" });
    updateMedia(book.id, { status: "in_progress" });
    at("2026-12-18T20:00:00Z");
    updateMedia(show.id, { status: "in_progress" });
    expect(mediaShelf().map((item) => item.id)).toEqual([show.id, book.id, game.id, film.id]);
    at("2026-12-19T20:00:00Z");
    logReading({ bookId: book.id, summary: "More", position: "Chapter 2" });
    expect(mediaShelf()[0]).toMatchObject({ id: book.id, daysRead: 1, position: "Chapter 2" });
    expect(listMedia({ kind: "show" }).map((item) => item.id)).toEqual([show.id]);
    expect(listMedia({ status: "done" }).map((item) => item.id)).toEqual([film.id]);
  });

  it("can be deleted and brought back, and never pass for a book", () => {
    const game = addMedia({ kind: "game", title: "Hades" });
    expect(() => getBook(game.id)).toThrow("Unknown book.");
    expect(() => logReading({ bookId: game.id, summary: "No" })).toThrow("Unknown book.");
    expect(() => createHabit({ name: "Play", bookId: game.id })).toThrow("Unknown book.");
    deleteMedia(game.id);
    expect(() => mediaItem(game.id)).toThrow("Unknown title.");
    expect(search("hades").media).toEqual([]);
    restoreMedia(game.id);
    expect(search("HADES")).toMatchObject({ books: [], media: [{ id: game.id, kind: "game", title: "Hades" }] });
  });

  it("counts what was finished and read between two days, best first", () => {
    const finish = (iso: string, kind: "film" | "book" | "game", title: string, rating: number | null) => {
      at(iso);
      return updateMedia(addMedia({ kind, title, rating }).id, { status: "done" });
    };
    finish("2026-11-30T20:00:00Z", "film", "Too early", 5);
    finish("2026-12-01T20:00:00Z", "film", "Fine", 3);
    // Before the day ends at 04:00, so it still counts for the 31st.
    finish("2027-01-01T02:00:00Z", "film", "Best", 5);
    finish("2026-12-10T20:00:00Z", "game", "Not rated", null);
    const book = finish("2026-12-11T20:00:00Z", "book", "Deep Work", 3);
    for (const date of ["2026-11-30", "2026-12-02", "2026-12-02", "2026-12-03"]) logReading({ bookId: book.id, date, summary: "Read" });
    addMedia({ kind: "show", title: "Still to see" });
    const stats = mediaStats("2026-12-01", "2026-12-31");
    expect(stats).toMatchObject({ finished: { film: 2, show: 0, book: 1, game: 1 }, daysRead: 2 });
    expect(stats.items.map((item) => item.title)).toEqual(["Best", "Deep Work", "Fine", "Not rated"]);
    expect(mediaStats("2025-01-01", "2025-12-31")).toEqual({ finished: { film: 0, show: 0, book: 0, game: 0 }, items: [], daysRead: 0 });
  });
});

describe("Claude and the API", () => {
  const call = async (client: Awaited<ReturnType<typeof mcpClient>>, name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    return result.isError ? text : JSON.parse(text);
  };

  it("adds, rates and lists every kind, and a book still answers as a book", async () => {
    const client = await mcpClient(newToken("write"));
    const { item, book } = await call(client, "add_media", { kind: "film", title: "Arrival", creator: "Denis Villeneuve", year: 2016 });
    expect(item).toMatchObject({ kind: "film", creator: "Denis Villeneuve", status: "backlog" });
    expect(book).toBeNull();
    expect(await call(client, "update_media", { id: item.id, status: "done", rating: 4 })).toMatchObject({ item: { rating: 4, finishedOn: TODAY }, book: null });
    expect(await call(client, "add_media", { title: "Deep Work", author: "Cal Newport" })).toMatchObject({ item: null, book: { author: "Cal Newport", daysRead: 0 } });
    expect(await call(client, "list_media")).toMatchObject({ films: [{ title: "Arrival" }], shows: [], books: [{ title: "Deep Work" }], games: [] });
    expect(await call(client, "list_media", { kind: "film", status: "done" })).toMatchObject({ films: [{ title: "Arrival" }], books: [] });
    expect(await call(client, "get_media", { id: item.id })).toMatchObject({ item: { title: "Arrival" }, book: null, log: [], waiting: [], habits: [], tasks: [] });
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(expect.arrayContaining(["Added the film “Arrival”", "Changed the film “Arrival”", "Added the book “Deep Work”"]));
  });

  it("answers over REST", async () => {
    const token = newToken("write");
    const { body } = await rest("POST", "/media", { token, body: { kind: "game", title: "Hades", creator: "Supergiant Games" } });
    expect(body.item).toMatchObject({ kind: "game", creator: "Supergiant Games" });
    expect((await rest("PATCH", `/media/${body.item.id}`, { token, body: { status: "in_progress" } })).body.item.startedOn).toBe(TODAY);
    expect((await rest("GET", "/media?kind=game", { token })).body.games).toHaveLength(1);
    expect((await rest("GET", "/media?kind=song", { token })).status).toBe(400);
    expect((await rest("POST", "/media", { token: newToken("read"), body: { kind: "film", title: "No" } })).status).toBe(403);
  });
});

describe("finding a title", () => {
  const answering = (body: unknown) => {
    const fetched = vi.fn(async (url: string) => {
      void url;
      return Response.json(body);
    });
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };

  it("reads Open Library's answer and leaves out what isn't a work", async () => {
    const fetched = answering({ docs: [{ key: "/works/OL17930368W", title: "Atomic Habits", author_name: ["James Clear"], first_publish_year: 2016, cover_i: 12539702 }, { key: "/books/1", title: "No" }, { key: "/works/OL2W", title: "Plain" }] });
    expect(await findMedia("book", "atomic & habits")).toEqual([
      { externalId: "/works/OL17930368W", title: "Atomic Habits", creator: "James Clear", year: 2016, cover: "https://covers.openlibrary.org/b/id/12539702-L.jpg?default=false", pages: null },
      { externalId: "/works/OL2W", title: "Plain", creator: "", year: null, cover: null, pages: null },
    ]);
    expect(fetched.mock.calls[0][0]).toContain("q=atomic+%26+habits");
  });

  it("reads TVmaze's shows", async () => {
    answering([
      { show: { id: 44933, name: "Severance", premiered: "2022-02-18", network: null, webChannel: { name: "Apple TV" }, image: { original: "https://static.tvmaze.com/a.jpg" } } },
      { show: { id: 1, name: "Unknown", premiered: null, image: null } },
    ]);
    expect(await findMedia("show", "severance")).toEqual([
      { externalId: "tvmaze:44933", title: "Severance", creator: "Apple TV", year: 2022, cover: "https://static.tvmaze.com/a.jpg" },
      { externalId: "tvmaze:1", title: "Unknown", creator: "", year: null, cover: null },
    ]);
  });

  it("keeps the films or the games among Wikipedia's articles", async () => {
    const fetched = answering(fakeArticles("https://upload.wikimedia.org"));
    expect(await findMedia("film", "arrival")).toEqual([{ externalId: "wikipedia:43991244", title: "Arrival", creator: "Denis Villeneuve", year: 2016, cover: "https://upload.wikimedia.org/wikipedia/cover.jpg" }]);
    expect(await findMedia("game", "hollow")).toEqual([{ externalId: "wikipedia:53391134", title: "Hollow Knight", creator: "Team Cherry", year: 2017, cover: null }]);
    expect(fetched.mock.calls.map(([url]) => new URL(url).searchParams.get("gsrsearch"))).toEqual(["arrival film", "hollow video game"]);
    answering({ batchcomplete: true });
    expect(await findMedia("film", "zzzz")).toEqual([]);
  });

  it.each([
    ["written and directed by J. J. Abrams. The film stars", "J. J. Abrams"],
    ["directed by Kevin S. Tenney. The film is", "Kevin S. Tenney"],
    ["directed by Gabriela Osio Vanden and Jack Weisman. A", "Gabriela Osio Vanden and Jack Weisman"],
    ["directed by Rudolph Maté, starring Edmond O'Brien", "Rudolph Maté"],
    ["directed by Jean-Jacques Annaud and released in", "Jean-Jacques Annaud"],
    ["with nobody named", ""],
  ])("finds who made it in “%s”", async (extract, creator) => {
    answering({ query: { pages: [{ pageid: 1, index: 1, title: "A film", description: "Film", extract }] } });
    expect((await findMedia("film", "a film"))?.[0].creator).toBe(creator);
  });

  it.each([
    ["developed by the Swedish company Mojang Studios for", "Mojang Studios"],
    ["developed and published by indie studio Maddy Makes Games. The player", "Maddy Makes Games"],
    ["developed by solo developer LocalThunk and published by Playstack", "LocalThunk"],
    ["developed by Mojang Studios and Double Eleven and published by", "Mojang Studios and Double Eleven"],
    ["developed by The 3DO Company for", "The 3DO Company"],
  ])("finds the studio in “%s”", async (extract, creator) => {
    answering({ query: { pages: [{ pageid: 1, index: 1, title: "A game", description: "Video game", extract }] } });
    expect((await findMedia("game", "a game"))?.[0].creator).toBe(creator);
  });

  it("does without when it's off or down, and asks once more when it was too often", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    expect(await findMedia("book", "deep work")).toBeNull();
    expect(await fetchCover("https://covers.openlibrary.org/b/id/12-L.jpg")).toBeNull();
    const busy = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", busy);
    expect(await findMedia("show", "severance")).toEqual([]);
    expect(busy).toHaveBeenCalledTimes(2);
    for (const name of ["BOOKS_URL", "TVMAZE_URL", "WIKIPEDIA_URL"]) vi.stubEnv(name, "off");
    for (const kind of ["film", "show", "book", "game"] as const) expect(await findMedia(kind, "deep work")).toBeNull();
    expect(busy).toHaveBeenCalledTimes(2);
  });

  it("only ever fetches covers from the places they come from", async () => {
    const fetched = vi.fn(async () => new Response("picture"));
    vi.stubGlobal("fetch", fetched);
    for (const address of ["http://localhost:8080/private", "https://upload.wikimedia.org.example.com/a.jpg", "http://upload.wikimedia.org/a.jpg", "file:///etc/passwd", "nonsense"]) expect(await fetchCover(address)).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
    expect((await fetchCover("https://static.tvmaze.com/a.jpg"))?.toString()).toBe("picture");
  });

  it("links to the page the details came from", () => {
    expect(mediaSource("tvmaze:44933")).toEqual({ name: "TVmaze", href: "https://www.tvmaze.com/shows/44933" });
    expect(mediaSource("wikipedia:43991244")?.href).toBe("https://en.wikipedia.org/?curid=43991244");
    expect(mediaSource("/works/OL2W")?.name).toBe("Open Library");
    expect(mediaSource(null)).toBeNull();
  });
});

describe("themes and collections for Claude", () => {
  const call = async (client: Awaited<ReturnType<typeof mcpClient>>, name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    return result.isError ? text : JSON.parse(text);
  };

  it("makes a collection in one call, reads it, changes it and brings it back", async () => {
    const client = await mcpClient(newToken("write"));
    await call(client, "add_media", { kind: "film", title: "Iron Man", year: 2008 });
    const items = [{ title: "Iron Man", kind: "film", year: 2008, section: "Phase One", note: "Where it starts" }, { title: "The Incredible Hulk", kind: "film", year: 2008, section: "Phase One", tag: "optional", minutes: 112 }, { title: "Loki, season 1", kind: "show", year: 2021, tag: "extra" }];
    const saved = await call(client, "save_collection", { name: "Marvel", style: "collection", items });
    expect(saved).toMatchObject({ collection: { name: "Marvel", titles: 3, seen: 0, pinned: false, fillsItself: false }, matched: [{ title: "Iron Man" }], leftOut: [] });
    expect(saved.added.map(({ title }: { title: string }) => title)).toEqual(["The Incredible Hulk", "Loki, season 1"]);
    const { id } = saved.collection;
    expect(await call(client, "list_collections")).toMatchObject({ collections: [{ id, name: "Marvel", titles: 3 }] });
    expect(await call(client, "get_collection", { id })).toMatchObject({ items: [{ title: "Iron Man", note: "Where it starts" }, { tag: "optional", minutes: 112 }, { tag: "extra", section: "" }] });
    expect((await call(client, "list_media", { kind: "film" })).films[0].collections).toEqual([id]);
    await call(client, "delete_collection", { id });
    expect(await call(client, "list_collections")).toEqual({ collections: [] });
    await call(client, "delete_collection", { id, undo: true });
    expect((await call(client, "get_collection", { id })).items).toHaveLength(3);
    const ids = saved.added.map(({ id: one }: { id: number }) => one);
    expect((await call(client, "delete_media", { ids })).titles).toHaveLength(2);
    expect((await call(client, "get_collection", { id })).items).toHaveLength(1);
    await call(client, "delete_media", { ids, undo: true });
    expect((await call(client, "get_collection", { id })).items).toHaveLength(3);
    expect(await call(client, "save_collection", { name: "Marvel", style: "collection" })).toContain("here already");
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(expect.arrayContaining(["Added the collection “Marvel”, with 2 new titles", "Deleted the collection “Marvel”", "Deleted 2 titles from Media", "Brought back 2 titles from Media"]));
  });

  it("answers over REST, and a read token can't change anything", async () => {
    const token = newToken("write");
    const { body } = await rest("POST", "/collections", { token, body: { name: "Comfort", style: "theme", items: [{ kind: "film", title: "Paddington 2", year: 2017 }] } });
    expect(body.collection).toMatchObject({ style: "theme", titles: 1 });
    expect((await rest("GET", "/collections", { token })).body.collections).toHaveLength(1);
    expect((await rest("GET", `/collections/${body.collection.id}`, { token })).body.items[0].title).toBe("Paddington 2");
    expect((await rest("POST", "/collections", { token: newToken("read"), body: { name: "No", style: "theme" } })).status).toBe(403);
    expect((await rest("POST", "/media/delete", { token, body: { ids: [] } })).status).toBe(400);
    expect((await rest("DELETE", `/collections/${body.collection.id}`, { token })).status).toBe(200);
  });

  it("never says anything that came from TMDB", async () => {
    const film = addMedia({ kind: "film", title: "Arrival" });
    const book = addMedia({ kind: "book", title: "Dune", minutes: 900 });
    const theme = createCollection({ name: "Scary", style: "theme", genre: "Horror" }).id;
    getDb().update(mediaItems).set({ minutes: 11_600, minutesFrom: "tmdb", seasons: 7001, episodes: 7002, releasedOn: "1999-09-09", genres: ["Horror"], language: "xx", coverKey: "cover/00000000-0000-0000-0000-000000000000", backdropKey: "cover/11111111-1111-1111-1111-111111111111", colours: ["#abcdef", "#abcdef", "#abcdef"], ground: { side: "light", colours: Array<string>(7).fill("#abcdef") }, externalId: "tmdb:movie:329865", detailsState: "done", tmdbFields: ["minutes", "cover"] }).where(eq(mediaItems.id, film.id)).run();
    fillThemes();
    const collection = createCollection({ name: "Space", style: "collection", mediaIds: [film.id] }).id;
    expect(getCollection(theme).items).toHaveLength(1);

    const client = await mcpClient(newToken("write"));
    const answers = [
      await call(client, "list_media"),
      await call(client, "get_media", { id: film.id }),
      await call(client, "update_media", { id: film.id, take: "Time" }),
      await call(client, "list_collections"),
      await call(client, "get_collection", { id: theme }),
      await call(client, "get_collection", { id: collection }),
      await call(client, "save_collection", { id: collection, line: "Far away", items: [{ id: film.id }] }),
      await call(client, "search", { query: "arrival" }),
      await call(client, "get_weekly_review"),
      await call(client, "get_wrapped"),
      await call(client, "save_title_scene", { id: film.id, scene: { light: "top" } }),
      await call(client, "get_page_design", { collectionId: collection }),
      await call(client, "get_page_design", { tab: "watch" }),
      await call(client, "get_page_design", { collectionId: theme }),
    ];
    const said = JSON.stringify(answers);
    for (const secret of ["11600", "7001", "7002", "1999-09-09", "Horror", "\"xx\"", "/api/media/", "00000000-0000", "11111111-1111", "abcdef", "329865", "tmdb"]) expect(said, secret).not.toContain(secret);
    expect(answers[1].item).toMatchObject({ title: "Arrival", minutes: null, hasPoster: true, collections: [collection] });
    expect(answers.slice(-3).map(({ titles, moreTitles }) => [titles.map(({ title, minutes }: { title: string; minutes: number | null }) => [title, minutes]), moreTitles])).toEqual([[[["Arrival", null]], false], [[["Arrival", null]], false], [[], true]]);
    // What he or Claude said may go out.
    expect((await call(client, "get_media", { id: book.id })).book.minutes).toBe(900);
    // The one exception (Egor, 28 Dec): to draw a title's background Claude sees its poster and the colours taken from it.
    const drawing = await call(client, "get_title_scene", { id: film.id });
    expect(Object.keys(drawing).sort()).toEqual(["howTo", "id", "kind", "note", "page", "scene", "state", "title", "year"]);
    expect(drawing.page).toEqual({ side: "light", colours: Array<string>(7).fill("#abcdef") });
    for (const secret of ["11600", "7001", "7002", "1999-09-09", "Horror", "\"xx\"", "/api/media/", "00000000-0000", "11111111-1111", "329865", "tmdb"]) expect(JSON.stringify(drawing), secret).not.toContain(secret);
    // A genre is what put it in the theme, so the theme says nothing about it.
    expect(answers[4]).toMatchObject({ collection: { titles: 0, fillsItself: true }, items: [] });
  });
});
