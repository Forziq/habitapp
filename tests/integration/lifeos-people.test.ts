import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, settings, users } from "@/db/schema";
import { DEFAULT_ACCENT } from "@/lib/accent";
import { completeJob, enqueueJob } from "@/server/services/ai-queue";
import { addCapture, listInbox, listKept, sortInboxItem } from "@/server/services/inbox";
import {
  addGroup, addLine, addPerson, comingBirthdays, deleteGroup, deleteLine, deletePerson, getPerson, listGroups, listPeople, peopleDirectory,
  restoreLine, restorePerson, searchPeople, setGiven, updateGroup, updateLine, updatePerson,
} from "@/server/services/people";
import { search } from "@/server/services/search";
import { setClaudeAccess } from "@/server/services/settings";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T20:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const names = (...queries: string[]) => searchPeople(queries).map(({ name }) => name);
const group = (name: string) => listGroups().find((one) => one.name === name)!;

/** Five people who have little in common. */
function everyone() {
  return {
    daniel: addPerson({ name: "Daniel Murphy", group: "uni", description: "From my databases lab", facts: ["Trades gold", "Has a black dog"] }).id,
    aoife: addPerson({ name: "Aoife Byrne", group: "College", description: "Works at the print shop", birthday: "2005-12-27", facts: ["Teaches climbing"] }).id,
    sean: addPerson({ name: "Seán", group: "Family", description: "My cousin in Cork", birthday: "01-20" }).id,
    pixel: addPerson({ name: "pixelfox", group: "Minecraft server", description: "Builds the redstone farms", notes: "Real name is Tom.\n\nLives in Leeds and works nights." }).id,
    maria: addPerson({ name: "Maria", group: "Friends", facts: ["Runs marathons", "Allergic to nuts"] }).id,
  };
}

describe("finding someone", () => {
  beforeEach(everyone);

  it.each([
    ["the word itself", "gold"],
    ["who does it", "trader"],
    ["another ending", "trading"],
    ["several people doing it", "traders"],
    ["a question", "who trades gold?"],
    ["a typo", "glod"],
    ["the start of a word", "gol"],
  ])("trades gold is found by %s", (_, query) => {
    expect(names(query)[0]).toBe("Daniel Murphy");
  });

  it("finds a ticker once it is written down", () => {
    expect(names("XAU")).toEqual([]);
    addLine("fact", searchPeople(["gold"])[0].id, "Mostly XAUUSD");
    expect(names("XAU")).toEqual(["Daniel Murphy"]);
  });

  it("knows a group by its other names", () => {
    for (const query of ["college", "uni", "university", "TU Dublin"]) expect(names(query).sort()).toEqual(["Aoife Byrne", "Daniel Murphy"]);
    expect(names("someone from uni who climbs")[0]).toBe("Aoife Byrne");
    expect(names("minecraft redstone")).toEqual(["pixelfox"]);
  });

  it("looks in who they are and in the notes, past accents and typos in names", () => {
    expect(names("sean")).toEqual(["Seán"]);
    expect(names("Aiofe")).toEqual(["Aoife Byrne"]);
    expect(names("cousins")).toEqual(["Seán"]);
    expect(names("printing")).toEqual(["Aoife Byrne"]);
    expect(names("climber")).toEqual(["Aoife Byrne"]);
    expect(names("marathon runner")).toEqual(["Maria"]);
    expect(names("alergic")).toEqual(["Maria"]);
    expect(names("tom")).toEqual(["pixelfox"]);
  });

  it("puts several ways of saying it together, best first", () => {
    const [first, ...others] = searchPeople(["commodities", "trades gold", "gold trader"]);
    expect(first).toMatchObject({ name: "Daniel Murphy", group: "College", description: "From my databases lab" });
    expect(first.score).toBeGreaterThan(80);
    expect(first.matches).toEqual([{ field: "fact", text: "Trades gold", words: ["Trades", "gold"] }]);
    expect(others).toEqual([]);
    // Someone who fits two of the queries comes before someone who fits one.
    expect(names("dog", "print shop", "gold")).toEqual(["Daniel Murphy", "Aoife Byrne"]);
  });

  it("gives a word that few people share more weight than their group", () => {
    const found = searchPeople(["college gold"]);
    expect(found.map(({ name }) => name)).toEqual(["Daniel Murphy", "Aoife Byrne"]);
    expect(found[0].score - found[1].score).toBeGreaterThan(30);
  });

  it("gives five at most, and nobody for words nobody has or signs alone", () => {
    for (let i = 0; i < 7; i++) addPerson({ name: `Player ${i}`, description: "Plays chess" });
    expect(searchPeople(["chess"])).toHaveLength(5);
    expect(searchPeople(["zebra"])).toEqual([]);
    expect(searchPeople(['"*() ^:'])).toEqual([]);
    expect(searchPeople(['gold" OR name:"'])[0].name).toBe("Daniel Murphy");
    expect(() => searchPeople([])).toThrow();
  });

  it("follows every change", () => {
    const { id } = searchPeople(["gold"])[0];
    const fact = getPerson(id).facts[0].id;
    updateLine("fact", fact, "Trades silver");
    expect([names("gold"), names("silver")]).toEqual([[], ["Daniel Murphy"]]);
    deleteLine("fact", fact);
    expect(names("silver")).toEqual([]);
    restoreLine("fact", fact);
    expect(names("silver")).toEqual(["Daniel Murphy"]);
    updatePerson(id, { name: "Danny", group: null });
    expect([names("murphy"), names("uni"), names("danny")]).toEqual([[], ["Aoife Byrne"], ["Danny"]]);
    deletePerson(id);
    expect([names("silver"), names("Dany")]).toEqual([[], []]);
    restorePerson(id);
    expect(names("silver")).toEqual(["Danny"]);
    updateGroup(group("Family").id, { name: "Family", aliases: ["clan"] });
    expect([names("clan"), names("relatives")]).toEqual([["Seán"], []]);
  });

  it("is part of the app's search", () => {
    expect(search("gold").people).toEqual([{ id: expect.any(Number), name: "Daniel Murphy", detail: "Trades gold" }]);
    expect(search("aoife").people).toMatchObject([{ detail: "College · Works at the print shop" }]);
  });

  it("lists everyone in a line each", () => {
    expect(peopleDirectory().map(({ line }) => line)).toEqual([
      "Aoife Byrne · College · Works at the print shop · Teaches climbing",
      "Daniel Murphy · College · From my databases lab · Trades gold; Has a black dog",
      "Maria · Friends · Runs marathons; Allergic to nuts",
      "pixelfox · Minecraft server · Builds the redstone farms",
      "Seán · Family · My cousin in Cork",
    ]);
  });
});

describe("people", () => {
  it("need only a name, and one a group", () => {
    expect(addPerson({ name: "  Sam   Kelly " })).toEqual({ id: 1, name: "Sam Kelly", group: null, description: "", birthday: null, notes: "", facts: [], gifts: [], photos: [] });
    expect(() => addPerson({ name: " " })).toThrow("Give them a name.");
    expect(() => addPerson({ name: "sam kelly" })).toThrow("here already");
    expect(addPerson({ name: "Sam Kelly", group: "Family" }).group).toBe("Family");
    expect(() => updatePerson(1, { group: "relatives" })).toThrow("here already");
    expect(() => updatePerson(1, {})).toThrow("Nothing to change.");
    expect(() => addPerson({ name: "X", birthday: "2005-02-30" })).toThrow("Not a valid birthday.");
    expect(updatePerson(1, { birthday: "02-29" })).toMatchObject({ name: "Sam Kelly", birthday: "02-29" });
  });

  it("join a group by any of its names, or start a new one", () => {
    expect(addPerson({ name: "A", group: "tu dublin" }).group).toBe("College");
    expect(addPerson({ name: "B", group: "Climbing wall" }).group).toBe("Climbing wall");
    expect(listGroups().map(({ name, count }) => [name, count])).toEqual([["College", 1], ["Family", 0], ["Friends", 0], ["Minecraft server", 0], ["Climbing wall", 1]]);
  });

  it("groups keep names apart and only go when empty", () => {
    const { id } = addPerson({ name: "A", group: "College" });
    expect(() => addGroup({ name: "Uni", aliases: [] })).toThrow("“Uni” is another name for College.");
    expect(() => addGroup({ name: "Gym", aliases: ["family"] })).toThrow("“family” is a group already.");
    addGroup({ name: "Gym", aliases: ["gym", "weights", "Weights", ""] });
    expect(group("Gym").aliases).toEqual(["weights"]);
    expect(() => deleteGroup(group("College").id)).toThrow("College still has people in it.");
    // Someone deleted can come back, without the group if it's gone by then.
    deletePerson(id);
    deleteGroup(group("College").id);
    restorePerson(id);
    expect(getPerson(id).group).toBeNull();
  });

  it("keep gift ideas, the ones to give first", () => {
    const { id } = addPerson({ name: "Aoife" });
    const chalk = addLine("gift", id, "Chalk bag");
    addLine("gift", id, "A plant");
    setGiven(chalk.id, true);
    expect(getPerson(id).gifts).toEqual([{ id: 2, text: "A plant", givenOn: null }, { id: 1, text: "Chalk bag", givenOn: "2026-12-24" }]);
    setGiven(chalk.id, false);
    deleteLine("gift", 2);
    expect(getPerson(id).gifts).toEqual([{ id: 1, text: "Chalk bag", givenOn: null }]);
    expect(() => addLine("gift", 99, "x")).toThrow("Unknown person.");
    expect(() => addLine("fact", id, " ")).toThrow("Write something");
  });

  it("have birthdays that show up two weeks before", () => {
    everyone();
    expect(comingBirthdays("2026-12-12")).toEqual([]);
    expect(comingBirthdays("2026-12-13")).toEqual([{ id: 2, name: "Aoife Byrne", date: "2026-12-27", daysLeft: 14, turns: 21 }]);
    expect(comingBirthdays("2026-12-27")).toMatchObject([{ daysLeft: 0 }]);
    expect(comingBirthdays("2026-12-28")).toEqual([]);
    expect(comingBirthdays("2026-12-24", 30).map(({ name }) => name)).toEqual(["Aoife Byrne", "Seán"]);
  });
});

describe("a captured note about someone", () => {
  it("becomes a fact, or goes under the notes when it's longer", () => {
    const { id } = addPerson({ name: "Aoife", notes: "Met at the wall." });
    const short = addCapture("Moved to Galway");
    expect(sortInboxItem(short.id, "person", {}, "hand", id).item).toMatchObject({ sortedTo: "person", personId: id, taskId: null });
    sortInboxItem(addCapture("Her brother is Mark.\nHe plays guitar.").id, "person", {}, "hand", id);
    expect(getPerson(id)).toMatchObject({ facts: [{ text: "Moved to Galway" }], notes: "Met at the wall.\n\nHer brother is Mark.\nHe plays guitar." });
    expect(names("galway")).toEqual(["Aoife"]);
    expect([listInbox(), listKept()]).toEqual([[], []]);
  });

  it("needs someone who is there, and stays in the Inbox otherwise", () => {
    const { id } = addCapture("Likes tea");
    expect(() => sortInboxItem(id, "person")).toThrow("Say who it's about.");
    expect(() => sortInboxItem(id, "person", {}, "hand", 9)).toThrow("Unknown person.");
    expect(() => sortInboxItem(id, "brain", {}, "hand", 9)).toThrow("only goes with destination person");
    expect(listInbox()).toHaveLength(1);
  });

  it("keeps its photo on their page, without a fact when it has no words", () => {
    vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret");
    const { id } = addPerson({ name: "Aoife" });
    const key = `capture/${"a".repeat(32)}.webp`;
    getDb().run(sql`INSERT INTO inbox_items (text, photo_key) VALUES ('Photo', ${key})`);
    sortInboxItem(listInbox()[0].id, "person", {}, "hand", id);
    expect(getPerson(id)).toMatchObject({ facts: [], photos: [{ thumb: expect.stringContaining("/"), full: expect.any(String) }] });
  });

  it("can be sorted by Claude from the queue", () => {
    const { id } = addPerson({ name: "Aoife" });
    const job = enqueueJob("sort_inbox", addCapture("Aoife is vegan").id);
    expect(() => completeJob({ id: job.id, destination: "person" })).toThrow("Say who");
    expect(completeJob({ id: job.id, destination: "person", personId: id })).toMatchObject({ job: { status: "done", result: "Sorted to person." }, item: { personId: id } });
    expect(getPerson(id).facts).toMatchObject([{ text: "Aoife is vegan" }]);
  });
});

describe("Claude and REST", () => {
  const read = (result: unknown) => JSON.parse((result as { content: { text: string }[] }).content[0].text);

  it("add, keep facts and gifts, search and read, and log it without what was written", async () => {
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args: object = {}) => read(await client.callTool({ name, arguments: args as Record<string, unknown> }));
    const { person } = await call("add_person", { name: "Daniel", group: "uni", description: "Databases lab", facts: ["Trades gold"] });
    expect(person).toMatchObject({ group: "College", facts: [{ text: "Trades gold" }] });
    await call("add_person_fact", { id: person.id, text: "Has a dog" });
    await call("add_gift_idea", { id: person.id, text: "Dog bowl" });
    expect(await call("get_person", { id: person.id })).toMatchObject({ person: { facts: [{}, { text: "Has a dog" }], gifts: [{ text: "Dog bowl", givenOn: null }] } });
    expect(await call("search_people", { queries: ["commodity trader", "gold"] })).toEqual({ people: [{ id: person.id, name: "Daniel", group: "College", description: "Databases lab", score: expect.any(Number), matched: ["Trades gold"] }] });
    expect(await call("people_directory")).toMatchObject({ people: [{ line: "Daniel · College · Databases lab · Trades gold; Has a dog" }], groups: [{ name: "College", aliases: ["uni", "university", "TU Dublin"], count: 1 }, {}, {}, {}] });
    expect(getDb().select({ entity: activityLog.entity, summary: activityLog.summary }).from(activityLog).all()).toEqual([
      { entity: "person", summary: "Added Daniel to People" },
      { entity: "person", summary: "Added a fact about Daniel" },
      { entity: "person", summary: "Added a gift idea for Daniel" },
    ]);
  });

  it("has the same over REST", async () => {
    const token = newToken("write");
    expect((await rest("POST", "/people", { token, body: { name: "Maria" } })).body.person).toMatchObject({ id: 1, name: "Maria" });
    expect((await rest("POST", "/people/1/facts", { token, body: { text: "Runs" } })).body.person.facts).toHaveLength(1);
    expect((await rest("POST", "/people/1/gifts", { token, body: { text: "Socks" } })).body.person.gifts).toHaveLength(1);
    expect((await rest("POST", "/people/search", { token: newToken("read"), body: { queries: ["running"] } })).body.people).toMatchObject([{ name: "Maria" }]);
    expect((await rest("GET", "/people/1", { token })).status).toBe(200);
    expect((await rest("GET", "/people/2", { token })).status).toBe(404);
    expect((await rest("GET", "/people", { token })).body.people).toHaveLength(1);
    expect((await rest("POST", "/people", { token: newToken("read"), body: { name: "No" } })).status).toBe(403);
  });

  it("People can be switched off, also as a place for notes", async () => {
    const owner = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
    getDb().insert(settings).values({ userId: owner.id, accent: DEFAULT_ACCENT }).run();
    const { id } = addPerson({ name: "Aoife" });
    const note = addCapture("Likes tea");
    const job = enqueueJob("sort_inbox", addCapture("Likes coffee").id);
    setClaudeAccess(owner.id, "people", false);
    const client = await mcpClient(newToken("write"));
    for (const [name, args] of [["people_directory", {}], ["sort_inbox_item", { id: note.id, destination: "person", personId: id }], ["complete_ai_job", { id: job.id, result: { destination: "person", personId: id } }]] as const) {
      expect(await client.callTool({ name, arguments: args })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("People is switched off") }] });
    }
    expect(await client.callTool({ name: "sort_inbox_item", arguments: { id: note.id, destination: "brain" } })).not.toMatchObject({ isError: true });
    expect(listPeople()).toHaveLength(1);
  });
});
