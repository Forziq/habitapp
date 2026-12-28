import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { mediaItems } from "@/db/schema";
import { mediaSource } from "@/lib/media";
import { findMedia } from "@/server/media-lookup";
import { createCollection, getCollection, takeOut } from "@/server/services/collections";
import { chooseTitle, refreshDueDetails, titleChoices } from "@/server/services/media-details";
import { addMedia, deleteMedia, mediaItem, updateMedia } from "@/server/services/media-items";
import { fakeArticles, fakeCover, fakeTmdb } from "../fake-media";
import { freshDb } from "./helpers";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T20:00:00Z");
let folder: string;
let asked: string[];
/** What a database answers instead of its usual. */
let instead: ((url: URL) => Response | null) | null;

beforeEach(() => {
  freshDb();
  folder = mkdtempSync(path.join(os.tmpdir(), "covers-"));
  vi.stubEnv("MEDIA_DIR", folder);
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
  vi.stubEnv("TMDB_TOKEN", "example");
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  asked = [];
  instead = null;
  const shared = globalThis as unknown as { detailsPausedUntil?: number; detailsRetryAt?: unknown };
  delete shared.detailsPausedUntil;
  delete shared.detailsRetryAt;
  vi.stubGlobal("fetch", vi.fn(async (address: string, init?: { headers?: Record<string, string> }) => {
    const url = new URL(address);
    asked.push(address);
    const other = instead?.(url);
    if (other) return other;
    if (url.host === "api.themoviedb.org") {
      const { status, body } = fakeTmdb(url, init?.headers?.authorization);
      return Response.json(body, { status });
    }
    if (url.host === "en.wikipedia.org") return Response.json(fakeArticles("https://upload.wikimedia.org"));
    if (url.host === "api.tvmaze.com") return Response.json([]);
    if (url.host === "openlibrary.org") return Response.json({ docs: [{ key: "/works/OL1W", title: "Dune", author_name: ["Frank Herbert"], first_publish_year: 1965, number_of_pages_median: 604 }, { key: "/works/OL2W", title: "Dune", author_name: ["Frank Herbert"], first_publish_year: 1965 }] });
    return new Response(new Uint8Array(await fakeCover()));
  }));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const row = (id: number) => getDb().select().from(mediaItems).where(eq(mediaItems.id, id)).get()!;
/** How many pictures are kept, each with its two sizes. */
const files = () => readdirSync(folder, { recursive: true }).filter((name) => String(name).endsWith("full.webp")).length;

describe("details from TMDB", () => {
  it("come by themselves: everything about a film, with its poster's colours", async () => {
    const { id, detailsState } = addMedia({ kind: "film", title: "arrival", year: 2016 });
    expect(detailsState).toBe("waiting");
    await refreshDueDetails();
    expect(row(id)).toMatchObject({ title: "arrival", creator: "Denis Villeneuve", year: 2016, minutes: 116, minutesFrom: "tmdb", releasedOn: "2016-11-10", genres: ["Drama", "Science Fiction", "Mystery"], language: "en", externalId: "tmdb:movie:329865", detailsState: "done", tmdbFields: ["creator", "minutes", "cover"] });
    expect(row(id).colours!.length).toBeGreaterThan(0);
    expect(row(id).ground).toMatchObject({ side: expect.any(String), colours: expect.any(Array) });
    expect(mediaItem(id).cover?.full).toContain("/api/media/cover/");
    expect(files()).toBe(2);
    expect(mediaSource("tmdb:movie:329865")).toEqual({ name: "TMDB", href: "https://www.themoviedb.org/movie/329865" });
    // The token never goes in an address.
    expect(asked.join()).not.toContain("example");
  });

  it("know a show's whole length, or that of the season in its title", async () => {
    const [show, season] = [addMedia({ kind: "show", title: "Severance" }), addMedia({ kind: "show", title: "Severance, season 2", year: 2025 })];
    await refreshDueDetails();
    expect(row(show.id)).toMatchObject({ creator: "Apple TV", year: 2022, minutes: 950, seasons: 2, episodes: 19 });
    expect(row(season.id)).toMatchObject({ title: "Severance, season 2", year: 2025, minutes: 150, seasons: null, episodes: 3, releasedOn: "2025-01-16" });
  });

  it("never write over what was typed, and do without a poster", async () => {
    const film = addMedia({ kind: "film", title: "Arrival", creator: "D. Villeneuve", year: 2017, minutes: 100 });
    const plain = addMedia({ kind: "film", title: "Plain Paper" });
    await refreshDueDetails();
    expect(row(film.id)).toMatchObject({ creator: "D. Villeneuve", year: 2017, minutes: 100, minutesFrom: "owner", tmdbFields: ["cover"] });
    expect(row(plain.id)).toMatchObject({ year: 2020, minutes: null, minutesFrom: null, coverKey: null, detailsState: "done" });
    // Typed over later, it's his from then on.
    updateMedia(plain.id, { year: 2021 });
    expect(row(plain.id).tmdbFields).toEqual([]);
  });

  it("ask which one it is when two share a name, and take his answer", async () => {
    const { id } = addMedia({ kind: "film", title: "Echo", year: 2019 });
    await refreshDueDetails();
    expect(row(id)).toMatchObject({ detailsState: "unsure", coverKey: null, externalId: null });
    const choices = await titleChoices(id);
    expect(choices?.map(({ externalId, year }) => [externalId, year])).toEqual([["tmdb:movie:21", 2019], ["tmdb:movie:22", 2019]]);
    expect(choices?.[0].poster).toMatch(/^data:image\/webp;base64,/);
    await chooseTitle(id, "tmdb:movie:22");
    expect(row(id)).toMatchObject({ detailsState: "done", minutes: 101, externalId: "tmdb:movie:22" });
    await expect(chooseTitle(id, "tmdb:movie:9")).rejects.toThrow("can't be found");
    const other = addMedia({ kind: "film", title: "Echo", creator: "Someone else" });
    await chooseTitle(other.id, null);
    expect(row(other.id)).toMatchObject({ detailsState: "done", externalId: null });
  });

  it("wait their turn: ten at a time, and all of them when it's turned away", async () => {
    for (let n = 0; n < 12; n++) addMedia({ kind: "film", title: `Nothing ${n}` });
    await refreshDueDetails();
    const waiting = () => getDb().select().from(mediaItems).all().filter(({ detailsState }) => detailsState === "waiting").length;
    expect(waiting()).toBe(2);
    await refreshDueDetails();
    expect(waiting()).toBe(0);
    const refused = addMedia({ kind: "film", title: "Refused" });
    const film = addMedia({ kind: "film", title: "Arrival" });
    await refreshDueDetails();
    expect([refused.id, film.id].map((id) => row(id).detailsState)).toEqual(["waiting", "waiting"]);
    await refreshDueDetails(NOW + 60_000);
    expect(row(film.id).detailsState).toBe("waiting");
    // The one that was refused doesn't hold up the others next time.
    await refreshDueDetails(NOW + 11 * 60_000);
    expect(row(film.id).detailsState).toBe("done");
    expect(row(refused.id).detailsState).toBe("waiting");
  }, 20_000);

  it("are asked for again after five months, and removed after six", async () => {
    const film = addMedia({ kind: "film", title: "Arrival", take: "Time" });
    const gone = addMedia({ kind: "film", title: "Spirited Away", creator: "Hayao Miyazaki" });
    await refreshDueDetails();
    deleteMedia(gone.id);
    const before = row(film.id);
    const count = asked.length;
    await refreshDueDetails(NOW + 149 * DAY);
    expect(asked).toHaveLength(count);
    vi.setSystemTime(NOW + 151 * DAY);
    await refreshDueDetails();
    expect(row(film.id).coverKey).not.toBe(before.coverKey);
    // The old pictures are gone: two for each of the two titles.
    expect(files()).toBe(4);
    vi.setSystemTime(NOW + 181 * DAY);
    await refreshDueDetails();
    expect(row(gone.id)).toMatchObject({ title: "Spirited Away", creator: "Hayao Miyazaki", minutes: null, genres: [], coverKey: null, backdropKey: null, externalId: null });
    expect(row(film.id)).toMatchObject({ minutes: 116, take: "Time" });
    // Without a token nothing can be asked again, so nothing is left at the end.
    vi.stubEnv("TMDB_TOKEN", "");
    vi.stubEnv("WIKIPEDIA_URL", "off");
    vi.setSystemTime(NOW + 340 * DAY);
    await refreshDueDetails();
    expect(row(film.id)).toMatchObject({ title: "Arrival", creator: "", year: null, minutes: null, releasedOn: null, take: "Time", tmdbFields: [] });
    expect(files()).toBe(0);
  });
});

describe("without TMDB", () => {
  it("films still get what Wikipedia knows, and books their pages", async () => {
    vi.stubEnv("TMDB_TOKEN", "");
    const [film, book] = [addMedia({ kind: "film", title: "Arrival" }), addMedia({ kind: "book", title: "Dune", creator: "Frank Herbert" })];
    await refreshDueDetails();
    expect(row(film.id)).toMatchObject({ creator: "Denis Villeneuve", year: 2016, minutes: null, externalId: "wikipedia:43991244", tmdbFields: [] });
    expect(row(film.id).coverKey).not.toBeNull();
    expect(row(book.id)).toMatchObject({ pages: 604, year: 1965, externalId: "/works/OL1W" });
    expect(asked.some((url) => url.includes("themoviedb"))).toBe(false);
  });

  it("the search falls back too when TMDB turns it away or has nothing", async () => {
    instead = (url) => (url.host === "api.themoviedb.org" ? new Response("", { status: 401 }) : null);
    expect((await findMedia("film", "arrival"))?.[0].externalId).toBe("wikipedia:43991244");
    instead = null;
    expect((await findMedia("film", "arrival"))?.[0]).toMatchObject({ externalId: "tmdb:movie:329865", year: 2016 });
    expect((await findMedia("film", "zzzz"))?.[0].externalId).toBe("wikipedia:43991244");
  });

  it("the demo asks nobody", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    addMedia({ kind: "film", title: "Arrival" });
    await refreshDueDetails();
    expect(asked).toEqual([]);
  });
});

it("a theme fills itself as the details come, around what he took out", async () => {
  const theme = createCollection({ name: "Horror", style: "theme", genre: "Horror" }).id;
  const plain = addMedia({ kind: "film", title: "Plain Paper" });
  await refreshDueDetails();
  expect(getCollection(theme).items.map(({ title }) => title)).toEqual(["Plain Paper"]);
  takeOut(theme, plain.id);
  const echo = addMedia({ kind: "film", title: "Echo", year: 2019 });
  await chooseTitle(echo.id, "tmdb:movie:22");
  vi.setSystemTime(NOW + 151 * DAY);
  await refreshDueDetails();
  expect(getCollection(theme).items.map(({ title }) => title)).toEqual(["Echo"]);
});
