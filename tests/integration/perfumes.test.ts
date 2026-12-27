import { beforeEach, describe, expect, it } from "vitest";
import { addMedia, listMedia, mediaItem, updateMedia } from "@/server/services/media-items";
import { addPerfume, deletePerfume, exportPerfumes, getPerfume, listPerfumes, restorePerfume, sayNote, updatePerfume } from "@/server/services/perfumes";
import { search } from "@/server/services/search";
import { freshDb, newToken, rest } from "./helpers";

beforeEach(freshDb);

const SAUVAGE = { name: "Sauvage", house: "Dior", strength: "Eau de parfum", year: 2018, top: ["Bergamot"], heart: ["Lavender", "Nutmeg"], base: ["Ambroxan", "Vanilla"] };
const VAULT = { name: "Sauvage", house: "The Essence Vault", strength: "Parfum", number: "197" };

describe("half stars in Media", () => {
  it("are kept as they are, and nothing between or beyond them", async () => {
    const { id } = addMedia({ kind: "film", title: "Arrival", rating: 4.5 });
    expect(mediaItem(id).rating).toBe(4.5);
    expect(updateMedia(id, { rating: 0.5 }).rating).toBe(0.5);
    for (const rating of [0, 4.3, 5.5]) expect(() => updateMedia(id, { rating })).toThrow();
    const token = newToken("write");
    expect((await rest("PATCH", `/media/${id}`, { token, body: { rating: 3.5 } })).body.item.rating).toBe(3.5);
    expect((await rest("GET", "/media", { token })).body.films[0].rating).toBe(3.5);
  });
});

describe("his shelves", () => {
  it("hold a perfume with its notes, on Tried unless he says otherwise", () => {
    const one = addPerfume(SAUVAGE);
    expect(one).toMatchObject({ title: "Sauvage", shelf: "tried", rating: null, buyAgain: null, vault: false, feel: [], factsBy: { name: { by: "egor" }, top: { by: "egor" } } });
    expect(one.notes.heart).toEqual([{ name: "Lavender", family: null, said: 0 }, { name: "Nutmeg", family: null, said: 0 }]);
    expect(one.factsBy.perfumer).toBeUndefined();
  });

  it("change shelf, stars and taps, and leave the rest alone", () => {
    const { id } = addPerfume(SAUVAGE);
    sayNote(id, "Vanilla", 1);
    const after = updatePerfume(id, { shelf: "owned", rating: 4.5, buyAgain: true, feel: ["Lasts well"], wear: ["Autumn", "Evening"], take: " The  one " });
    expect(after).toMatchObject({ shelf: "owned", rating: 4.5, buyAgain: true, feel: ["Lasts well"], wear: ["Autumn", "Evening"], take: "The one", year: 2018 });
    expect(updatePerfume(id, { base: ["Vanilla", "vanilla", "Cedar"] }).notes.base).toEqual([{ name: "Vanilla", family: null, said: 1 }, { name: "Cedar", family: null, said: 0 }]);
    expect(() => updatePerfume(id, {})).toThrow("Nothing to change.");
    expect(() => updatePerfume(id, { rating: 4.2 })).toThrow();
    expect(() => sayNote(id, "Oud", 1)).toThrow("isn’t in it");
  });

  it("take each strength once", () => {
    addPerfume(SAUVAGE);
    expect(addPerfume({ ...SAUVAGE, strength: "Eau de toilette" }).id).toBe(2);
    expect(() => addPerfume({ ...SAUVAGE, name: "SAUVAGE" })).toThrow("on your shelves already");
    expect(addPerfume(VAULT).id).toBe(3);
    expect(addPerfume({ ...VAULT, intense: true }).title).toBe("Sauvage Intense, No. 197");
  });

  it("can lose one and get it back", () => {
    const { id } = addPerfume(SAUVAGE);
    sayNote(id, "Vanilla", -1);
    deletePerfume(id);
    expect(listPerfumes()).toEqual([]);
    expect(() => getPerfume(id)).toThrow("Unknown perfume.");
    expect(search("sauv").perfumes).toEqual([]);
    restorePerfume(id);
    expect(getPerfume(id).notes.base[1].said).toBe(-1);
    expect(search("dior").perfumes).toEqual([{ id, title: "Sauvage", house: "Dior" }]);
    expect(exportPerfumes()[0].notes).toHaveLength(5);
  });

  it("never count as films, shows, books or games", () => {
    addPerfume({ ...SAUVAGE, rating: 5 });
    expect(listMedia()).toEqual([]);
  });
});

describe("Essence Vault's versions", () => {
  it("find their original, whichever comes first", () => {
    const version = addPerfume(VAULT);
    expect(version.originalId).toBeNull();
    const toilette = addPerfume({ ...SAUVAGE, strength: "Eau de toilette" });
    expect(getPerfume(version.id).originalId).toBe(toilette.id);
    const parfum = addPerfume(SAUVAGE);
    expect(getPerfume(version.id).originalId).toBe(toilette.id);
    expect(addPerfume({ ...VAULT, intense: true }).originalId).toBe(parfum.id);
    expect(addPerfume({ ...VAULT, name: "Sauvage Elixir" }).originalId).toBeNull();
  });
});
