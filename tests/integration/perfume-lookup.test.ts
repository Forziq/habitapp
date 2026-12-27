import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findPerfumes, fits, perfumeDetails, readVaultName, vaultVersions } from "@/server/perfume-lookup";
import { addFoundPerfume } from "@/server/services/perfume-add";
import { checkFound } from "@/server/services/perfume-check";
import { addPerfume, listPerfumes } from "@/server/services/perfumes";
import { servePerfumes } from "../fake-perfumes";
import { freshDb, newToken, rest } from "./helpers";

let server: Server;
let host: string;
const asked: string[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    asked.push(request.url!);
    void servePerfumes(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  host = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  freshDb();
  asked.length = 0;
  vi.stubEnv("PERFUMES_URL", `${host}/perfumes/mcp`);
  vi.stubEnv("SCENTO_URL", `${host}/scento`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Essence Vault's names", () => {
  it.each([
    ["Sauvage", { name: "Sauvage", number: null, intense: false }],
    ["Perfect - 813", { name: "Perfect", number: "813", intense: false }],
    ["Sauvage - 197 - Intense", { name: "Sauvage", number: "197", intense: true }],
    ["Eros (Intense)", { name: "Eros", number: null, intense: true }],
    ["Baracatt Rouge 540 - 461 - Intense", { name: "Baracatt Rouge 540", number: "461", intense: true }],
    ["Vanilla 28", { name: "Vanilla 28", number: null, intense: false }],
  ])("reads “%s”", (written, read) => expect(readVaultName(written)).toEqual(read));
});

describe("what counts as found", () => {
  const sauvage = { name: "Sauvage", house: "Dior", number: null };
  it("is every word he typed, a typo aside", () => {
    for (const query of ["sauvage", "Dior Sauvage EDP", "sauvge", "sauv"]) expect(fits(query, sauvage)).toBe(true);
    for (const query of ["sauvage chanel", "market stall oud", "aventus"]) expect(fits(query, sauvage)).toBe(false);
    expect(fits("khamra lattafa", { name: "Khamrah", house: "Lattafa", number: null })).toBe(true);
    expect(fits("acqua di gio", { name: "Acqua di Giò Profumo", house: "Giorgio Armani", number: null })).toBe(true);
  });
});

describe("finding a perfume", () => {
  it("lists each strength, the one he typed first, and Essence Vault's two lines once each", async () => {
    const found = (await findPerfumes("sauvage edp"))!;
    expect(found[0]).toEqual({ source: "scentverdict", externalId: "dior-sauvage-eau-de-parfum", name: "Sauvage", house: "Dior", strength: "Eau de parfum", year: 2018, number: null, intense: false });
    expect(found.map(({ house, strength, intense, number }) => [house, strength, intense, number])).toEqual([
      ["Dior", "Eau de parfum", false, null],
      ["The Essence Vault", "Eau de parfum", false, "197"],
      ["Dior", "Eau de toilette", false, null],
      ["The Essence Vault", "Parfum", true, "197"],
    ]);
  });

  it("asks Scento when nothing fits, and says so when neither has it", async () => {
    expect(await findPerfumes("cedar lane")).toEqual([{ source: "scento", externalId: "cedar-lane", name: "Cedar Lane", house: "Example House", strength: "Extrait de parfum", year: null, number: null, intense: false }]);
    expect(await findPerfumes("oud from the market stall")).toEqual([]);
  });

  it("keeps the notes by phase with what kind of smell they are, and never the hours", async () => {
    const details = await perfumeDetails({ source: "scentverdict", externalId: "dior-sauvage-eau-de-parfum", name: "Sauvage", house: "Dior", strength: "Eau de parfum" });
    expect(details!.notes.base).toEqual([{ name: "Ambroxan", family: "musk" }, { name: "Vanilla", family: "gourmand" }]);
    expect(JSON.stringify(details)).not.toMatch(/hours/i);
  });

  it("gets the notes from Scento when ScentVerdict has none", async () => {
    const details = await perfumeDetails({ source: "scentverdict", externalId: "example-quiet-paper-eau-de-parfum", name: "Quiet Paper", house: "Example House", strength: "Eau de parfum" });
    expect(details).toMatchObject({ perfumer: "A. Perfumer", notes: { top: [{ name: "Bergamot" }], heart: [{ name: "Iris" }] } });
  });

  it("keeps one session open for the next question", async () => {
    vi.stubEnv("PERFUMES_URL", `${host}/perfumes/mcp?one`);
    await findPerfumes("sauvage");
    const first = asked.length;
    await findPerfumes("aventus");
    expect(asked.length - first).toBe(1);
  });

  it("does without when they're off or down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("PERFUMES_URL", "http://localhost:1/mcp");
    vi.stubEnv("SCENTO_URL", "http://localhost:1");
    expect(await findPerfumes("sauvage")).toBeNull();
    for (const name of ["PERFUMES_URL", "SCENTO_URL"]) vi.stubEnv(name, "off");
    expect(await findPerfumes("sauvage")).toBeNull();
    expect(await vaultVersions("Sauvage")).toEqual([]);
    expect(await perfumeDetails({ source: "scentverdict", externalId: "x", name: "Sauvage", house: "Dior", strength: "" })).toBeNull();
  });
});

describe("Essence Vault's versions", () => {
  it("are the usual one and Intense by the whole name, Intense first", async () => {
    expect(await vaultVersions("Sauvage")).toEqual([
      { name: "Sauvage", number: "197", intense: true, strength: "Parfum", externalId: "the-essence-vault-sauvage-197-intense-parfum" },
      { name: "Sauvage", number: "197", intense: false, strength: "Eau de parfum", externalId: "the-essence-vault-sauvage-eau-de-parfum" },
    ]);
    // Aventus for Her has an Intense, Aventus hasn't here.
    expect((await vaultVersions("Aventus")).map(({ name, intense }) => [name, intense])).toEqual([["Aventus", false]]);
  });
});

describe("adding what was found", () => {
  it("fills everything in and keeps the versions he hasn't got", async () => {
    const [found] = (await findPerfumes("dior sauvage edp"))!;
    const one = await addFoundPerfume(found, "own");
    expect(one).toMatchObject({ title: "Sauvage", strength: "Eau de parfum", year: 2018, shelf: "own", source: "scentverdict", factsBy: { top: { by: "lookup" }, year: { by: "lookup" } } });
    expect(one.notes.heart).toHaveLength(4);
    expect(one.vaultFound.map(({ intense }) => intense)).toEqual([true, false]);
  });

  it("ties a version to the original he has, and looks for its other line", async () => {
    const original = addPerfume({ name: "Sauvage", house: "Dior" });
    const found = (await findPerfumes("essence vault sauvage"))!.find(({ intense }) => intense)!;
    const version = await addFoundPerfume(found, "try");
    expect(version).toMatchObject({ title: "Sauvage Intense, No. 197", vault: true, originalId: original.id });
    expect(version.vaultFound.map(({ intense }) => intense)).toEqual([false]);
  });
});

describe("checking one against his taste", () => {
  const rate = (name: string, rating: number, base: string[]) => addPerfume({ name, rating, top: ["Bergamot"], heart: ["Lavender"], base });

  it("saves nothing, asks for the notes once, and says how many more he has to rate", async () => {
    vi.stubEnv("PERFUMES_URL", `${host}/perfumes/mcp?check`);
    const [found] = (await findPerfumes("khamrah"))!;
    const before = asked.length;
    const first = await checkFound(found);
    expect(first).toMatchObject({ match: null, toRate: 5, onShelf: null, words: { short: expect.any(String) } });
    expect(asked.length - before).toBe(1);
    for (const [i, rating] of [5, 4.5, 4, 2, 1].entries()) rate(`P${i}`, rating, rating > 3 ? ["Vanilla", "Tonka Bean"] : ["Oud"]);
    const { match, toRate } = await checkFound(found);
    expect(toRate).toBe(0);
    expect(match!.pros.map(({ name }) => name)).toContain("Vanilla");
    expect(asked.length - before).toBe(1);
    expect(listPerfumes()).toHaveLength(5);
  });

  it("knows one that is on his shelves already, and leaves its own stars out", async () => {
    const [found] = (await findPerfumes("dior sauvage edp"))!;
    const { id } = await addFoundPerfume(found, "own");
    expect((await checkFound(found)).onShelf).toBe(id);
  });

  it("answers Claude the same, read only", async () => {
    const [found] = (await findPerfumes("angel"))!;
    const { status, body } = await rest("POST", "/perfumes/check", { token: newToken("read"), body: { found } });
    expect(status).toBe(200);
    expect(body).toMatchObject({ match: null, notes: { top: ["Cotton Candy", "Coconut"] }, inWords: expect.stringContaining("It starts sweet") });
  });
});
