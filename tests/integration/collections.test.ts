import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { mediaItems } from "@/db/schema";
import { addTitles, createCollection, deleteCollection, getCollection, listCollections, membership, moveTitle, openCollection, restoreCollection, saveCollection, takeOut, updateCollection, updatePlace } from "@/server/services/collections";
import { addMedia, deleteMedia, deleteMany, listMedia, mediaItem, restoreMedia } from "@/server/services/media-items";
import { freshDb } from "./helpers";

beforeEach(() => {
  freshDb();
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-test");
});
afterEach(() => vi.unstubAllEnvs());

const film = (title: string, year: number | null = null) => addMedia({ kind: "film", title, year }).id;
const titles = (collectionId: number) => getCollection(collectionId).items.map(({ title }) => title);
const collection = (name: string, mediaIds: number[] = []) => createCollection({ name, style: "collection", mediaIds }).id;

describe("a collection", () => {
  it("keeps its titles in order, each once, with a heading, a tag and a note", () => {
    const [a, b, c] = ["A", "B", "C"].map((title) => film(title));
    const id = collection("Marvel", [a, b, a]);
    addTitles(id, [c, b]);
    expect(titles(id)).toEqual(["A", "B", "C"]);
    updatePlace(id, a, { section: " Phase  One ", tag: "optional", note: "Where it starts" });
    expect(getCollection(id).items[0]).toMatchObject({ section: "Phase One", tag: "optional", note: "Where it starts" });
    moveTitle(id, c, 0);
    expect(getCollection(id).items.map(({ title, section }) => `${title} ${section}`)).toEqual(["C Phase One", "A Phase One", "B "]);
    expect(() => moveTitle(id, 999, 0)).toThrow("isn’t in it");
    expect(() => updatePlace(id, a, { note: "x".repeat(301) })).toThrow("300");
    expect(() => collection("marvel")).toThrow("here already");
  });

  it("lets a title be taken out and brought back to its place, and loses one that's deleted", () => {
    const [a, b, c] = ["A", "B", "C"].map((title) => film(title));
    const id = collection("Marvel", [a, b, c]);
    updatePlace(id, b, { note: "Stay" });
    takeOut(id, b);
    expect(titles(id)).toEqual(["A", "C"]);
    expect(mediaItem(b).title).toBe("B");
    takeOut(id, b, true);
    expect(getCollection(id).items[1]).toMatchObject({ title: "B", note: "Stay" });
    deleteMedia(a);
    expect(titles(id)).toEqual(["B", "C"]);
    restoreMedia(a);
    expect(titles(id)).toEqual(["A", "B", "C"]);
  });

  it("can be pinned, one at a time, and deleted without its titles", () => {
    const [one, two] = [collection("One", [film("A")]), collection("Two")];
    updateCollection(one, { pinned: true });
    updateCollection(two, { pinned: true, route: "short" });
    openCollection(one);
    expect(listCollections().map(({ name, pinned, route }) => [name, pinned, route])).toEqual([["One", false, "full"], ["Two", true, "short"]]);
    expect(getCollection(one).openedAt).not.toBeNull();
    deleteCollection(one);
    expect(() => getCollection(one)).toThrow("Unknown");
    expect(listMedia()).toHaveLength(1);
    expect(membership().size).toBe(0);
    restoreCollection(one);
    expect(titles(one)).toEqual(["A"]);
  });
});

describe("a theme that fills itself", () => {
  const horror = (title: string) => {
    const id = film(title);
    getDb().update(mediaItems).set({ genres: ["Horror"] }).run();
    return id;
  };

  it("takes what has its genre, never what he took out, and stops when it's switched off", () => {
    const [a, b] = [horror("A"), horror("B")];
    const id = createCollection({ name: "Horror", style: "theme", genre: "Horror" }).id;
    expect(titles(id)).toEqual(["A", "B"]);
    takeOut(id, a);
    const byHand = film("Mine");
    addTitles(id, [byHand]);
    updateCollection(id, { genre: null });
    horror("C");
    updateCollection(id, { line: "Lights off" });
    expect(titles(id)).toEqual(["B", "Mine"]);
    updateCollection(id, { genre: "Horror" });
    expect(new Set(titles(id))).toEqual(new Set(["B", "Mine", "C"]));
    // Put back by him, it's his choice and stays.
    addTitles(id, [a]);
    updateCollection(id, { genre: "Comedy" });
    expect(new Set(titles(id))).toEqual(new Set(["A", "Mine"]));
    expect(membership({ byHandOnly: true }).get(b)).toBeUndefined();
    expect(() => updateCollection(collection("Marvel"), { genre: "Horror" })).toThrow("Only a theme");
  });
});

describe("a whole collection in one go", () => {
  const marvel = Array.from({ length: 39 }, (_, n) => ({ kind: "film" as const, title: `Film ${n + 1}`, year: 2008 + Math.floor(n / 3), section: n < 6 ? "Phase One" : "Later", tag: n % 5 === 4 ? ("optional" as const) : ("essential" as const), note: `Why ${n + 1}`, minutes: 100 + n }));

  it("adds what's missing, finds what's there, and doubles nothing", () => {
    const known = film("film 2");
    const other = film("Film 3", 1984);
    const result = saveCollection({ name: "Marvel", style: "collection", items: marvel });
    expect(result).toMatchObject({ created: true, leftOut: [] });
    expect(result.matched).toEqual([{ id: known, title: "film 2" }]);
    expect(result.added).toHaveLength(38);
    // A remake isn't the same film.
    expect(result.collection.items[2].id).not.toBe(other);
    expect(result.collection.items[1]).toMatchObject({ id: known, year: 2008, minutes: 101, minutesFrom: "claude", section: "Phase One", note: "Why 2" });
    expect(listMedia()).toHaveLength(40);
    expect(saveCollection({ id: result.collection.id, items: marvel })).toMatchObject({ created: false, added: [], leftOut: [] });
    expect(listMedia()).toHaveLength(40);
  });

  it("reorders, keeps what isn't said, and leaves out without deleting", () => {
    const { collection: saved } = saveCollection({ name: "Marvel", style: "collection", items: marvel.slice(0, 3) });
    const [one, two, three] = saved.items.map(({ id }) => id);
    const result = saveCollection({ id: saved.id, items: [{ id: three, tag: "extra" }, { id: one }] });
    expect(result.leftOut).toEqual([{ id: two, title: "Film 2" }]);
    expect(result.collection.items).toMatchObject([{ id: three, tag: "extra", note: "Why 3" }, { id: one, tag: "essential", note: "Why 1" }]);
    expect(mediaItem(two).title).toBe("Film 2");
    expect(saveCollection({ id: saved.id, line: "In order" }).collection).toMatchObject({ line: "In order", items: [{}, {}] });
  });

  it("is all or nothing", () => {
    const before = listMedia().length;
    expect(() => saveCollection({ name: "Marvel", style: "collection", items: [...marvel, marvel[0]] })).toThrow("in the list twice");
    expect(() => saveCollection({ name: "Marvel", style: "collection", items: [marvel[0], { id: 999 }] })).toThrow("Unknown title");
    expect(() => saveCollection({ name: "Marvel" })).toThrow("needs a name and a style");
    expect(() => saveCollection({ name: "Marvel", style: "collection", items: Array.from({ length: 151 }, () => marvel[0]) })).toThrow();
    expect(listMedia()).toHaveLength(before);
    expect(listCollections()).toEqual([]);
  });
});

it("hides up to a hundred titles at once and brings them back, or none of them", () => {
  const ids = ["A", "B", "C"].map((title) => film(title));
  expect(deleteMany(ids.slice(0, 2), false).map(({ title }) => title)).toEqual(["A", "B"]);
  expect(listMedia().map(({ title }) => title)).toEqual(["C"]);
  expect(() => deleteMany([ids[2], ids[0]], false)).toThrow("Unknown title");
  expect(listMedia()).toHaveLength(1);
  deleteMany(ids.slice(0, 2), true);
  expect(listMedia()).toHaveLength(3);
});
