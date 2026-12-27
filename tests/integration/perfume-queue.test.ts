import { beforeEach, describe, expect, it } from "vitest";
import { SHAPE_NAMES } from "@/lib/perfumes";
import { INSTRUCTIONS } from "@/lib/ai-queue";
import { cancelJob, completeJob, dismissJob, enqueueJob, getJob, listQueue, type CompleteInput } from "@/server/services/ai-queue";
import { createList } from "@/server/services/lists";
import { addByHand, saveFetched } from "@/server/services/perfume-add";
import { answerChanges, sawMissingShape } from "@/server/services/perfume-describe";
import { addPerfume, deletePerfume, getPerfume, sayNote, updatePerfume, type FoundPerfume } from "@/server/services/perfumes";
import { runJob } from "@/server/services/ai-run";
import { completeTask, listTasks } from "@/server/services/tasks";
import { freshDb, mcpClient, newToken } from "./helpers";

beforeEach(freshDb);

const LOOK = { glass: ["#cfe3f2", "#a9cbe6"] as [string, string], see: 0.85, liquid: "#7fb2dc", cap: ["#8d99a8", "#eef3f8"] as [string, string], label: null };
const FOUND: FoundPerfume = { source: "scentverdict", externalId: "x", name: "Angel", house: "Mugler", strength: "Eau de parfum", year: 1992, intense: false, number: null };
const NOTES = { top: [{ name: "Coconut", family: "fruity" }], heart: [{ name: "Honey", family: "gourmand" }], base: [{ name: "Patchouli", family: "earthy" }] };
const found = (extra: Partial<FoundPerfume> = {}) => saveFetched({ ...FOUND, ...extra, details: { notes: NOTES }, vaultFound: [] }, "tried");

const describeIt = (perfumeId: number, perfume: CompleteInput["perfume"]) => completeJob({ id: enqueueJob("describe_perfume", perfumeId).id, perfume });

describe("joining Claude's queue", () => {
  it("happens by itself for a new one, and shows it by its name", () => {
    const one = found();
    expect(one.queued).toBe(true);
    expect(listQueue().groups).toMatchObject([{ type: "describe_perfume", label: "Describe a perfume", jobs: [{ targetId: one.id, summary: "Angel · Mugler" }] }]);
    expect(listQueue(["brain"]).total).toBe(0);
    cancelJob("describe_perfume", one.id);
    expect(getPerfume(one.id).queued).toBe(false);
    enqueueJob("describe_perfume", one.id);
    deletePerfume(one.id);
    expect(listQueue().total).toBe(0);
  });

  it("is only for what is missing with Essence Vault, whose bottle is known", () => {
    const vault = { house: "The Essence Vault", strength: "Parfum", year: null, number: "544", intense: true };
    // Its original isn't on his shelves, so the small bottle beside it is still to be coloured.
    expect(found(vault).queued).toBe(true);
    freshDb();
    found();
    expect(found(vault).queued).toBe(false);
    expect(found({ ...vault, intense: false, number: null }).queued).toBe(true);
  });

  it("tells Claude what is blank and which shapes there are, and nothing of what he thinks of it", () => {
    const { id } = addByHand({ name: "Oud oil", shelf: "tried", rating: 3, take: "Secret line" });
    const detail = getJob(enqueueJob("describe_perfume", id).id);
    expect(detail.perfume).toMatchObject({ title: "Oud oil", redo: false, needsBottle: true, needsOriginalBottle: false });
    expect(detail.perfume!.blank).toEqual(["house", "strength", "year", "perfumer", "family", "top", "heart", "base", "shape", "look"]);
    expect(detail.perfume!.shapes).toHaveLength(SHAPE_NAMES.length);
    expect(JSON.stringify(detail)).not.toContain("Secret line");
    expect(INSTRUCTIONS.describe_perfume).toContain("theessencevault.co.uk");
  });

  it("isn't for OpenRouter", async () => {
    await expect(runJob({ type: "describe_perfume", targetId: found().id })).rejects.toThrow("Only Claude");
  });
});

describe("what Claude writes", () => {
  it("fills blanks at once and says who from, and leaves what is there for him to decide", () => {
    const { id } = found();
    updatePerfume(id, { rating: 4.5, take: "Mine", feel: ["Too sweet"] });
    sayNote(id, "Honey", 1);
    const { job } = describeIt(id, { shape: "facet", look: LOOK, facts: { perfumer: "Olivier Cresp", year: 1993, strength: "eau de PARFUM", heart: ["Honey", "Red Fruits"] }, sources: { perfumer: "parfumo.com", year: "mugler.com", strength: "mugler.com", heart: "parfumo.com" } });
    expect(job.result).toBe("Filled in 3 things, 2 things to look at.");
    const after = getPerfume(id);
    expect(after).toMatchObject({ perfumer: "Olivier Cresp", shape: "facet", look: { liquid: "#7fb2dc" }, year: 1992, queued: false, rating: 4.5, take: "Mine", feel: ["Too sweet"], shelf: "tried" });
    expect(after.factsBy).toMatchObject({ perfumer: { by: "claude", source: "parfumo.com" }, year: { by: "lookup" }, look: { by: "claude" } });
    expect(after.changes).toMatchObject([{ field: "year", before: 1992, after: 1993, source: "mugler.com" }, { field: "heart", before: ["Honey"], after: ["Honey", "Red Fruits"] }]);

    answerChanges(id, after.changes[0].id, false);
    expect(getPerfume(id)).toMatchObject({ year: 1992, changes: [{ field: "heart" }] });
    answerChanges(id, "all", true);
    const done = getPerfume(id);
    expect(done.notes.heart).toMatchObject([{ name: "Honey", said: 1 }, { name: "Red Fruits", said: 0 }]);
    expect(done).toMatchObject({ changes: [], factsBy: { heart: { by: "claude", source: "parfumo.com" } } });
    expect(() => answerChanges(id, "all", true)).toThrow("answered already");
  });

  it("changes nothing on a redo until he says so, and a second redo replaces what waits", () => {
    const { id } = found();
    describeIt(id, { shape: "facet", look: LOOK });
    expect(getJob(enqueueJob("describe_perfume", id).id).perfume!.redo).toBe(true);
    describeIt(id, { shape: "orb", look: { ...LOOK, liquid: "#112233" } });
    describeIt(id, { shape: "drop", look: LOOK });
    expect(getPerfume(id)).toMatchObject({ shape: "facet", look: { liquid: "#7fb2dc" }, changes: [{ field: "shape", before: "facet", after: "drop" }] });
  });

  it("must say where a fact is from, and can't send anything that is his", () => {
    const { id } = found();
    expect(() => describeIt(id, { facts: { year: 1993 } })).toThrow("source of year");
    expect(() => describeIt(id, { facts: { rating: 5 } as never })).toThrow();
    expect(() => describeIt(id, { look: { ...LOOK, liquid: "url(#x)" } })).toThrow();
    expect(() => completeJob({ id: enqueueJob("describe_perfume", id).id })).toThrow("needs perfume");
  });

  it("gives an Essence Vault one its original's bottle, and keeps its own", () => {
    const { id } = found({ house: "The Essence Vault", strength: "Parfum", intense: true, number: null });
    expect(getJob(enqueueJob("describe_perfume", id).id).perfume).toMatchObject({ needsBottle: false, needsOriginalBottle: true, blank: expect.arrayContaining(["number"]) });
    describeIt(id, { facts: { number: "544" }, sources: { number: "a shop's page" }, shape: "orb", look: LOOK, originalBottle: { shape: "facet", look: LOOK } });
    expect(getPerfume(id)).toMatchObject({ title: "Angel Intense, No. 544", shape: null, look: null, originalBottle: { shape: "facet" } });
    // Asked to look again, Claude may give that one a better shape.
    expect(getJob(enqueueJob("describe_perfume", id).id).perfume).toMatchObject({ redo: true, needsOriginalBottle: true });
    describeIt(id, { originalBottle: { shape: "bubble", look: LOOK } });
    expect(getPerfume(id).originalBottle).toMatchObject({ shape: "bubble" });
  });

  it("may say in simple words what it smells like, which only it writes", () => {
    const { id } = found();
    expect(INSTRUCTIONS.describe_perfume).toContain("simple English");
    describeIt(id, { shape: "facet", look: LOOK, plain: "Like candyfloss at a fair, then chocolate." });
    describeIt(id, { plain: "Candyfloss, then dark chocolate." });
    expect(getPerfume(id)).toMatchObject({ plain: "Candyfloss, then dark chocolate.", changes: [] });
  });

  it("may close it with a reason, which he sees", () => {
    const { id } = found();
    dismissJob(enqueueJob("describe_perfume", id).id, "No pictures of it anywhere.");
    expect(getPerfume(id)).toMatchObject({ queued: false, closed: "No pictures of it anywhere." });
  });
});

describe("a shape the library hasn't got", () => {
  const star = { shape: "facet" as const, look: LOOK, missingShape: { name: "star-shaped", description: "A five-pointed star standing on two points." } };

  it("becomes one task on LifeOS, and the next perfume that wants it is added there", () => {
    const list = createList("LifeOS");
    const angel = found();
    describeIt(angel.id, star);
    describeIt(angel.id, star);
    const alien = found({ name: "Alien", externalId: "y" });
    describeIt(alien.id, { ...star, missingShape: { name: "Star shaped bottle", description: "The same star." } });
    const tasks = listTasks({ search: "Draw a" });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: "Draw a star-shaped bottle for Angel", listId: list.id });
    for (const part of ["five-pointed", "src/lib/perfume-shapes.ts", "Angel by Mugler", "Alien by Mugler", "Ask Claude to redo it"]) expect(tasks[0].notes).toContain(part);
    expect(tasks[0].notes.match(/Angel by Mugler/g)).toHaveLength(1);
    expect(getPerfume(angel.id)).toMatchObject({ shape: "facet", wantedShape: "star-shaped", wantedShapeSeen: false });
    sawMissingShape(angel.id);
    expect(getPerfume(angel.id).wantedShapeSeen).toBe(true);

    // Once it's drawn, another wish for it is a new task.
    completeTask(tasks[0].id);
    describeIt(alien.id, star);
    expect(listTasks({ search: "Draw a" })).toHaveLength(1);
  });

  it("goes to the Inbox without that list", () => {
    describeIt(found().id, star);
    expect(listTasks({ search: "Draw a" })[0].listName).toBe("Inbox");
  });
});

it("goes through MCP from the queue to the page", async () => {
  const { id } = addPerfume({ name: "Angel", house: "Mugler" });
  const jobId = enqueueJob("describe_perfume", id).id;
  const client = await mcpClient(newToken("write"));
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    return { error: result.isError, text: (result.content as { text: string }[])[0].text };
  };
  expect(JSON.parse((await call("get_ai_job", { id: jobId })).text).perfume.blank).toContain("look");
  const done = await call("complete_ai_job", { id: jobId, perfume: { shape: "facet", look: LOOK, facts: { year: 1992 }, sources: { year: "mugler.com" } } });
  expect(done.error).toBeFalsy();
  expect(getPerfume(id)).toMatchObject({ year: 1992, shape: "facet" });
});
