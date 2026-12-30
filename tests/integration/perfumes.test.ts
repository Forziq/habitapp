import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { DEFAULT_ACCENT } from "@/lib/accent";
import { addMedia, listMedia, mediaItem, updateMedia } from "@/server/services/media-items";
import { addPerfume, deletePerfume, getPerfume, listPerfumes, restorePerfume, sayNote, updatePerfume } from "@/server/services/perfumes";
import { getPerfumeTaste } from "@/server/services/perfume-taste";
import { search } from "@/server/services/search";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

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
    expect(one).toMatchObject({ title: "Sauvage", shelf: "tried", rating: null, buyAgain: null, vault: false, feel: [], factsBy: { name: { by: "owner" }, top: { by: "owner" } } });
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

describe("Claude and the API", () => {
  const call = async (client: Awaited<ReturnType<typeof mcpClient>>, name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    return result.isError ? text : JSON.parse(text);
  };

  it("adds, changes, deletes and brings back, and keeps a log of it", async () => {
    const client = await mcpClient(newToken("write"));
    const { perfume } = await call(client, "add_perfume", { name: "Sauvage", house: "Dior", shelf: "own", rating: 4.5 });
    expect(perfume).toMatchObject({ title: "Sauvage", shelf: "own", rating: 4.5, queued: true });
    expect((await call(client, "update_perfume", { id: perfume.id, take: "The one" })).perfume.take).toBe("The one");
    expect((await call(client, "list_perfumes", { shelf: "own" })).perfumes).toHaveLength(1);
    await call(client, "delete_perfume", { id: perfume.id });
    expect(await call(client, "get_perfume", { id: perfume.id })).toBe("Unknown perfume.");
    expect((await call(client, "delete_perfume", { id: perfume.id, undo: true })).perfume.take).toBe("The one");
    expect(await call(client, "add_perfume", { shelf: "own" })).toBe("Give found or a name.");
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(["Added the perfume “Sauvage”", "Changed the perfume “Sauvage”", "Deleted the perfume “Sauvage”", "Brought back the perfume “Sauvage”"]);
  });

  it("looks one up over REST and adds what was found", async () => {
    const found = { source: "scentverdict", externalId: "x", name: "Sauvage", house: "Dior", strength: "Eau de parfum", year: 2018, intense: false, number: null };
    for (const name of ["PERFUMES_URL", "SCENTO_URL"]) vi.stubEnv(name, "off");
    const token = newToken("write");
    expect((await rest("GET", "/perfumes/find?q=sauvage", { token })).body).toEqual({ found: [], unavailable: true });
    const added = await rest("POST", "/perfumes", { token, body: { found, shelf: "try", take: "Smelled it on a friend" } });
    expect(added.body.perfume).toMatchObject({ year: 2018, shelf: "try", take: "Smelled it on a friend" });
    expect((await rest("POST", "/perfumes", { token, body: { found } })).status).toBe(409);
    expect((await rest("POST", "/perfumes", { token: newToken("read"), body: { found } })).status).toBe(403);
    vi.unstubAllEnvs();
  });

  it("is off with the Brain switch", async () => {
    const owner = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
    getDb().insert(settings).values({ userId: owner.id, accent: DEFAULT_ACCENT, claudeModulesOff: ["brain"] }).run();
    const client = await mcpClient(newToken("write"));
    expect(await call(client, "get_perfume_taste")).toMatch(/off|Settings/);
  });
});

describe("what Claude reads to suggest", () => {
  it("has his words, stars, notes and Essence Vault's versions, and says what is Intense", () => {
    const original = addPerfume({ ...SAUVAGE, shelf: "owned", rating: 4.5, buyAgain: false, take: "Loud", feel: ["Lasts well"] });
    sayNote(original.id, "Vanilla", 1);
    addPerfume({ ...VAULT, intense: true, shelf: "own", rating: 4, top: ["Bergamot"], base: ["Vanilla"] });
    addPerfume({ name: "Cologne", house: "Mugler", rating: 4, top: ["Bergamot"] });
    addPerfume({ name: "Aventus", house: "Creed", shelf: "try", rating: 1, top: ["Bergamot"] });
    const { perfumes, notes, families } = getPerfumeTaste();
    expect(perfumes.find(({ name }) => name === "Sauvage")).toEqual({
      id: original.id, name: "Sauvage", house: "Dior", strength: "Eau de parfum", shelf: "owned", stars: 4.5, line: "Loud", top: "Bergamot", heart: "Lavender, Nutmeg", base: "Ambroxan, Vanilla",
      liked: "Vanilla", feel: ["Lasts well"], buyAgain: false, vault: [{ name: "Sauvage Intense, No. 197", intense: true, has: "own", likedLess: true }],
    });
    expect(perfumes.find(({ name }) => name.includes("Intense"))).toMatchObject({ inspiredBy: "Sauvage", leftOut: "His taste goes by Sauvage by Dior." });
    // One he hasn't tried says nothing about his taste.
    expect(perfumes.find(({ name }) => name === "Aventus")!.stars).toBeUndefined();
    expect(notes.highest).toContainEqual({ note: "Bergamot", stars: 4.3, in: 2 });
    expect(families).toContainEqual({ family: "Citrus", stars: 4.3, in: 2 });
  });

  it("stays small with a hundred perfumes", () => {
    const names = ["Bergamot", "Lemon", "Lavender", "Rose", "Jasmine", "Cedar", "Vanilla", "Amber", "Musk", "Oud", "Patchouli", "Vetiver", "Saffron", "Cinnamon"];
    for (let i = 0; i < 100; i++) {
      const pick = (from: number) => names.filter((_, n) => (n + i + from) % 5 === 0);
      addPerfume({ name: `Perfume number ${i}`, house: "A house with a name", strength: "Eau de parfum", year: 2000, rating: (i % 10) / 2 + 0.5, take: "Something he wrote about it, about this long.", top: pick(0), heart: pick(1), base: pick(2), feel: ["Lasts well"], wear: ["Winter"] });
    }
    expect(JSON.stringify(getPerfumeTaste()).length).toBeLessThan(45_000);
  });
});
