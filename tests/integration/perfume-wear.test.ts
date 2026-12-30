import { beforeEach, describe, expect, it } from "vitest";
import { PERFUME_SHELF } from "@/lib/ai-queue";
import { cancelJob, completeJob, enqueueJob, getJob, listQueue, type CompleteInput } from "@/server/services/ai-queue";
import { getPerfumeTaste } from "@/server/services/perfume-taste";
import { addPerfume, deletePerfume, getPerfume, restorePerfume, updatePerfume } from "@/server/services/perfumes";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

beforeEach(freshDb);

const job = () => listQueue().groups.find(({ type }) => type === "wear_perfumes")?.jobs.at(0);
/** Claude does the job that waits. */
const answer = (wear: CompleteInput["wear"]) => completeJob({ id: getJob(job()!.id).job.id, wear });
const own = (extra: Partial<Parameters<typeof addPerfume>[0]> = {}) => addPerfume({ name: "Harbour", house: "Tide", shelf: "own", rating: 4, top: ["Bergamot"], ...extra });
const ADVICE = "Cold evenings out. Two sprays.";

describe("the job", () => {
  it("joins the queue by itself, once, for what he owns or wants to try", () => {
    addPerfume({ name: "Souk", shelf: "tried", rating: 3 });
    expect(job()).toBeUndefined();
    const { id } = own();
    updatePerfume(id, { rating: 4.5 });
    updatePerfume(id, { wear: ["Winter"] });
    expect(listQueue().counts.wear_perfumes).toBe(1);
    expect(job()).toMatchObject({ targetId: PERFUME_SHELF, summary: "1 perfume on Own it and To try" });
  });

  it("comes back for stars, ticks and moves, and for nothing else", () => {
    const { id } = own();
    const queuedBy = (change: () => void) => {
      cancelJob("wear_perfumes", PERFUME_SHELF);
      change();
      return job() !== undefined;
    };
    expect(queuedBy(() => updatePerfume(id, { take: "Mine", year: 2001 }))).toBe(false);
    expect(queuedBy(() => updatePerfume(id, { rating: 4 }))).toBe(false);
    expect(queuedBy(() => updatePerfume(id, { rating: 2 }))).toBe(true);
    expect(queuedBy(() => updatePerfume(id, { feel: ["Too sweet"] }))).toBe(true);
    expect(queuedBy(() => updatePerfume(id, { wear: ["Boat trips"] }))).toBe(true);
    const other = addPerfume({ name: "Souk", shelf: "tried" }).id;
    expect(queuedBy(() => updatePerfume(other, { shelf: "owned" }))).toBe(false);
    expect(queuedBy(() => updatePerfume(other, { shelf: "try" }))).toBe(true);
    expect(queuedBy(() => void deletePerfume(other))).toBe(true);
    expect(queuedBy(() => restorePerfume(other))).toBe(true);
    // With nothing left to advise on there is no job.
    updatePerfume(id, { shelf: "owned" });
    updatePerfume(other, { shelf: "owned" });
    expect(job()).toBeUndefined();
    expect(() => enqueueJob("wear_perfumes", PERFUME_SHELF)).toThrow("Nothing is on Own it or To try.");
  });

  it("is queued again when he changes something while Claude is at it", () => {
    const { id } = own();
    const read = getJob(job()!.id);
    updatePerfume(id, { rating: 2 });
    completeJob({ id: read.job.id, wear: [{ id, advice: ADVICE, when: [] }] });
    expect(job()).toMatchObject({ status: "queued" });
    expect(job()!.id).not.toBe(read.job.id);
  });

  it("shows his ticks, his own categories and what may be an original", () => {
    own({ wear: ["winter", "gym bag"] });
    addPerfume({ name: "Tobacco and Vanilla", house: "The Essence Vault", shelf: "try" });
    const { wear, instructions } = getJob(job()!.id);
    expect(wear!.categories).toEqual(expect.arrayContaining(["Everyday", "Late night", "Gym bag"]));
    expect(wear!.perfumes[0]).toMatchObject({ title: "Harbour", ticks: ["Winter", "Gym bag"], yours: [], hasNotes: true, essenceVault: false });
    expect(wear!.perfumes[1]).toMatchObject({ essenceVault: true, inspiredBy: null, hasNotes: false });
    expect(wear!.originals).toEqual([{ id: 1, title: "Harbour", house: "Tide" }]);
    expect(instructions).toContain("settleTick");
  });
});

describe("what Claude ticks", () => {
  it("stays apart from his until he takes it, and never comes back once he takes it off", () => {
    const { id } = own({ wear: ["Winter"] });
    expect(answer([{ id, advice: ADVICE, when: ["winter", "Date", "late night", "Opera"] }]).job.result).toBe("Said when to wear 1 perfume.");
    expect(getPerfume(id)).toMatchObject({ wearAdvice: ADVICE, wear: ["Winter"], wearByClaude: ["Date", "Late night", "Opera"], wearQuestion: null });
    updatePerfume(id, { wear: ["Winter", "Date"] });
    expect(getPerfume(id)).toMatchObject({ wear: ["Winter", "Date"], wearByClaude: ["Late night", "Opera"], wearRefused: [] });
    updatePerfume(id, { wear: ["Winter"] });
    expect(getPerfume(id).wearRefused).toEqual(["Date"]);
    answer([{ id, advice: ADVICE, when: ["Date", "Gym"] }]);
    expect(getPerfume(id).wearByClaude).toEqual(["Gym"]);
    // Changing his mind clears it.
    expect(updatePerfume(id, { wear: ["Winter", "Date"] }).wearRefused).toEqual([]);
  });

  it("must be for every perfume with notes, and only for those on the two shelves", () => {
    const { id } = own();
    const bare = addPerfume({ name: "Bare", shelf: "try" }).id;
    const tried = addPerfume({ name: "Tried", shelf: "tried" }).id;
    expect(() => answer([])).toThrow(`Still missing: Harbour (id ${id}).`);
    const good = { id, advice: ADVICE, when: [] };
    expect(() => answer([good, { ...good, id: tried }])).toThrow("isn’t on Own it or To try");
    expect(() => answer([good, good])).toThrow("once");
    expect(getPerfume(id).wearAdvice).toBe("");
    answer([good]);
    expect(getPerfume(bare).wearAdvice).toBe("");
  });

  it("may tie an Essence Vault one to its original, without queueing the job again", () => {
    const original = addPerfume({ name: "Tobacco Vanille", house: "Tom Ford", shelf: "tried", rating: 3.5, top: ["Tobacco"] }).id;
    const copy = addPerfume({ name: "Tobacco and Vanilla", house: "The Essence Vault", shelf: "own", rating: 1.5, top: ["Tobacco"] }).id;
    expect(getPerfume(copy).goesBy.counts).toBe(true);
    answer([{ id: copy, advice: ADVICE, when: [], originalId: original }]);
    expect(getPerfume(copy)).toMatchObject({ originalId: original, goesBy: { counts: false, other: original } });
    expect(job()).toBeUndefined();
    // Its other line is tied to the same one.
    expect(addPerfume({ name: "Tobacco and Vanilla", house: "The Essence Vault", intense: true }).originalId).toBe(original);
    expect(() => updatePerfume(original, { originalId: copy })).toThrow("Only one of Essence Vault’s");
    expect(updatePerfume(copy, { originalId: null }).goesBy.counts).toBe(true);
  });
});

describe("a tick Claude doubts", () => {
  const question = { tick: "summer", text: "It’s thick and sweet. Do you wear it in real heat?" };

  it("stays his until they settle it, and isn't asked about again once he keeps it", () => {
    const { id } = own({ wear: ["Summer", "Winter"] });
    expect(answer([{ id, advice: ADVICE, when: [], question }]).job.result).toContain("with 1 question for you");
    expect(getPerfume(id)).toMatchObject({ wear: ["Summer", "Winter"], wearQuestion: { tick: "Summer", text: question.text } });
    updatePerfume(id, { settleTick: true });
    expect(getPerfume(id)).toMatchObject({ wear: ["Summer", "Winter"], wearQuestion: null, wearSettled: ["Summer"] });
    expect(() => updatePerfume(id, { settleTick: true })).toThrow("no question");
    updatePerfume(id, { rating: 5 });
    expect(() => answer([{ id, advice: ADVICE, when: [], question }])).toThrow("don’t ask again");
    expect(() => answer([{ id, advice: ADVICE, when: [], question: { ...question, tick: "Gym" } }])).toThrow("isn’t one of his ticks");
  });

  it("is settled too when the tick goes", () => {
    const { id } = own({ wear: ["Summer", "Winter"] });
    answer([{ id, advice: ADVICE, when: [], question }]);
    expect(updatePerfume(id, { wear: ["Winter"] })).toMatchObject({ wearQuestion: null, wearRefused: ["Summer"] });
  });
});

it("a tap of his own is written one way, and has a length", () => {
  const { id } = own({ feel: ["powdery"] });
  const other = addPerfume({ name: "Souk", feel: ["POWDERY", "too sweet", " Powdery "] });
  expect([getPerfume(id).feel, other.feel]).toEqual([["Powdery"], ["Powdery", "Too sweet"]]);
  for (const bad of ["", "   ", "x".repeat(25)]) expect(() => updatePerfume(id, { feel: [bad] })).toThrow();
});

it("goes through the API and MCP, down to what he is missing", async () => {
  const { id } = own({ wear: ["Winter", "Evening"] });
  const client = await mcpClient(newToken("write"));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return JSON.parse((result.content as { text: string }[])[0].text);
  };
  const read = await call("get_ai_job", { id: job()!.id });
  expect(read.wear.perfumes).toHaveLength(1);
  expect(Object.keys(read.resultShape.properties)).toEqual(["wear"]);
  await call("complete_ai_job", { id: read.job.id, result: { wear: [{ id, advice: ADVICE, when: ["Date"], question: { tick: "Winter", text: "Sure?" } }] } });
  expect((await call("get_perfume", { id })).perfume).toMatchObject({ wearByClaude: ["Date"], wearAdvice: ADVICE, wearQuestion: { tick: "Winter" }, countsForTaste: true });
  expect((await call("update_perfume", { id, settleTick: true, wear: ["Winter", "Evening", "Boat trips"] })).perfume).toMatchObject({ wear: ["Winter", "Evening", "Boat trips"], wearQuestion: null });

  const taste = (await rest("GET", "/perfumes/taste", { token: newToken("read") })).body;
  expect(taste.perfumes[0]).toMatchObject({ wear: ["Winter", "Evening", "Boat trips"], wearByClaude: ["Date"] });
  const missing = getPerfumeTaste().missing.map(({ when }) => when);
  expect(missing).toEqual(expect.arrayContaining(["Everyday", "Winter days"]));
  for (const filled of ["Date", "Winter evenings", "Boat trips"]) expect(missing).not.toContain(filled);
  expect(taste.howToSuggest).toContain("biggest gap first");
});
