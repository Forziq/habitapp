import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, brainItems, settings, users } from "@/db/schema";
import { AI_JOB_TYPES } from "@/lib/ai-queue";
import { enqueueJob, resultSchema } from "@/server/services/ai-queue";
import * as brain from "@/server/services/brain";
import * as money from "@/server/services/money";
import * as people from "@/server/services/people";
import { setClaudeAccess } from "@/server/services/settings";
import * as tasks from "@/server/services/tasks";
import { HARBOUR } from "../unit/firms";
import { freshDb, mcpClient, newToken } from "./helpers";

/** In characters. Claude loads the few tools a chat needs, so what counts is that each one stays small. */
const TOOL_LIMIT = 5_000;
/** An app that loads them all at once still has to cope: past this, look at the whole list again. */
const LIST_LIMIT = 250_000;

let client: Awaited<ReturnType<typeof mcpClient>>;
let userId: number;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date("2027-01-15T12:00:00Z"), toFake: ["Date"] });
  freshDb();
  userId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId }).run();
  client = await mcpClient(newToken("write"));
  return () => void vi.useRealTimers();
});

async function call(name: string, input: Record<string, unknown> = {}) {
  const answer = await client.callTool({ name, arguments: input });
  const text = (answer.content as { text: string }[])[0].text;
  return answer.isError ? { error: text } : JSON.parse(text);
}
const lastLogged = () => getDb().select().from(activityLog).all().at(-1)?.summary;

describe("the tools Claude has", () => {
  it("are each small enough to load when they're needed", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => ({ name: tool.name, size: JSON.stringify(tool).length })).filter(({ size }) => size > TOOL_LIMIT)).toEqual([]);
    expect(JSON.stringify(tools).length).toBeLessThan(LIST_LIMIT);
  });

  it("explain a field once: a tool that changes something points to the one that adds it", async () => {
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(by.update_task.description).toContain("explained in add_task");
    const dueTime = (name: string) => (by[name].inputSchema.properties as Record<string, { description?: string; type: string[] }>).dueTime;
    expect(dueTime("add_task")).toMatchObject({ type: ["string", "null"], description: expect.any(String) });
    expect(dueTime("update_task")).toMatchObject({ type: ["string", "null"] });
    expect(dueTime("update_task").description).toBeUndefined();
  });

  it("have settings that say what they take", async () => {
    const { settings: now, takes } = await call("get_settings");
    expect(Object.keys(takes).sort()).toEqual(Object.keys(now).sort());
    expect((await call("update_settings", { weekStart: "sunday" })).settings.weekStart).toBe("sunday");
    expect((await call("update_settings", { weekStart: "friday" })).error).toContain("weekStart");
    expect((await call("update_settings", { nope: 1 })).error).toContain("nope");
  });

  it("set up a practice account and change its rules, with the shape at hand", async () => {
    // Asked for with nothing in it: every mistake at once, and how it should look.
    const { error } = await call("setup_practice_account", { rules: {} });
    expect(error).toContain("rules.stages");
    expect(error).toContain("rules.firm");
    const shape = JSON.parse(error.slice(error.indexOf("{")));
    expect(shape.properties.stages.items.properties.maxLoss.required).toEqual(["limit"]);
    expect(await call("setup_practice_account", { rules: { ...HARBOUR, day: {} } })).toMatchObject({ saved: false, account: null, review: { missing: [expect.stringContaining("day start"), expect.any(String)] } });
    // Some apps send an object as text.
    const { account } = await call("setup_practice_account", { rules: JSON.stringify(HARBOUR), commit: true });
    const listed = await call("list_practice_attempts", { id: account.accountId });
    expect(listed.rulesShape).toEqual(shape);
    expect(listed.rules).toMatchObject({ name: "Harbour 50K", size: 50_000 });
    const [evaluation, funded] = HARBOUR.stages;
    const changed = await call("update_practice_rules", { id: account.accountId, rules: { ...listed.rules, stages: [{ ...evaluation, target: { money: 2500 } }, funded] }, commit: true });
    expect(changed.saved).toBe(true);
    expect((await call("list_practice_attempts", { id: account.accountId })).rules.stages[0].target).toEqual({ money: 2500 });
  });

  it("complete a job with its result, and say so when the fields come beside it", async () => {
    const split = tasks.createTask({ title: "Move house" });
    const detail = await call("get_ai_job", { id: enqueueJob("split_task", split.id).id });
    expect(detail.resultShape).toMatchObject({ type: "object", required: ["subtasks"], properties: { subtasks: { type: "array" } } });
    expect(detail.instructions).toContain("resultShape");
    expect((await call("complete_ai_job", { id: detail.job.id, result: { subtasks: [] } })).error).toMatch(/subtasks.*[^]*get_ai_job/);
    expect((await call("complete_ai_job", { id: detail.job.id, result: { subtasks: ["Pack"] } })).task.subtasks).toMatchObject([{ title: "Pack" }]);
    const again = enqueueJob("split_task", split.id).id;
    expect((await call("complete_ai_job", { id: again, subtasks: ["Van"] })).error).toMatch(/subtasks[^]*belongs in result/);
    expect((await call("complete_ai_job", { id: again, summary: "Two steps", result: { subtasks: ["Van", "Keys"] } })).job).toMatchObject({ status: "done", result: "Two steps" });
    const text = enqueueJob("split_task", split.id).id;
    expect((await call("complete_ai_job", { id: text, result: JSON.stringify({ subtasks: ["Post"] }) })).task.subtasks).toHaveLength(4);
    // Every type but the design has a shape.
    expect(AI_JOB_TYPES.filter((type) => resultSchema(type) === null)).toEqual(["design_page"]);
  });

  it("correct one money entry and leave the rest of it alone", async () => {
    const list = money.createMoneyList({ name: "Reselling things", colour: "cobalt" });
    const { entry } = await call("add_money_entry", { amount: 23.4, note: "Tesco", category: "groceries", date: "2027-01-10" });
    expect((await call("update_money_entry", { id: entry.id, amount: 24.5 })).entry.line).toMatch(/^10 Jan: −?€24\.50 Tesco \(.+, groceries\)$/);
    expect((await call("update_money_entry", { id: entry.id, list: "reselling things", category: null, date: "2027-01-11" })).entry.line).toMatch(/^11 Jan: −?€24\.50 Tesco \(Reselling things\)$/);
    expect(money.getEntry(entry.id)).toMatchObject({ listId: list.id, amountMinor: 2450, category: null });
    expect(await call("update_money_entry", { id: entry.id })).toEqual({ error: "Nothing to change." });
    expect((await call("update_money_entry", { id: entry.id, date: "2027-02-01" })).error).toBeTruthy();
    expect((await call("update_money_entry", { id: 99, amount: 1 })).error).toContain("Unknown entry");
  });

  it("add, change, end and bring back a subscription", async () => {
    expect((await call("save_subscription", { name: "Spotify" })).error).toContain("needs a name, an amount");
    const { id, subscription } = await call("save_subscription", { name: "Spotify", amount: 11.99, nextRenewal: "2027-02-03" });
    expect(subscription).toMatchObject({ amount: "€11.99", cadence: "monthly", remind: true, nextRenewal: "2027-02-03" });
    expect((await call("save_subscription", { id, amount: 12.99 })).subscription).toMatchObject({ name: "Spotify", amount: "€12.99", nextRenewal: "2027-02-03" });
    expect((await call("list_subscriptions")).subscriptions).toHaveLength(1);
    expect(await call("save_subscription", { id, ended: true })).toEqual({ id, name: "Spotify", subscription: null });
    expect(lastLogged()).toBe("Ended the subscription Spotify");
    expect((await call("list_subscriptions")).subscriptions).toEqual([]);
    expect((await call("save_subscription", { id, ended: false })).subscription).toMatchObject({ amount: "€12.99" });
    expect((await call("save_subscription", { ended: true })).error).toBeTruthy();
  });

  it("change a person and what's in Brain, and say who wrote it", async () => {
    const { id } = people.addPerson({ name: "Dan", facts: ["Trades gold"] });
    expect((await call("update_person", { id, birthday: "03-14", description: "From college" })).person).toMatchObject({ name: "Dan", birthday: "03-14", description: "From college", facts: [{ text: "Trades gold" }] });
    const lesson = brain.addBrainItem({ kind: "lesson", text: "Wait for the close" });
    const writer = () => getDb().select().from(brainItems).all()[0].writtenBy;
    await call("update_brain_item", { id: lesson.id, note: "From Tuesday's trade" });
    expect(writer()).toBeNull();
    expect((await call("update_brain_item", { id: lesson.id, text: "Wait for the candle to close" })).item).toMatchObject({ text: "Wait for the candle to close", note: "From Tuesday's trade" });
    expect(writer()).toBe("claude");
    brain.updateBrainItem(lesson.id, { text: "Wait for it to close" });
    expect(writer()).toBeNull();
  });

  it("add and rename a task list, never two with one name", async () => {
    const { list } = await call("add_task_list", { name: "Van" });
    expect((await call("add_task_list", { id: list.id, name: "The van" })).list).toMatchObject({ id: list.id, name: "The van" });
    expect((await call("add_task_list", { name: "the VAN" })).error).toContain("already");
    const inbox = (await call("list_lists")).lists[0];
    expect((await call("add_task_list", { id: inbox.id, name: "Post" })).error).toContain("keeps its name");
  });

  it("go by the switches in Settings", async () => {
    for (const area of ["money", "tasks", "people", "brain"] as const) setClaudeAccess(userId, area, false);
    for (const [name, input] of [["update_money_entry", { id: 1, amount: 1 }], ["list_subscriptions", {}], ["save_subscription", { id: 1, ended: true }], ["add_task_list", { name: "x" }], ["update_person", { id: 1, name: "x" }], ["update_brain_item", { id: 1, text: "x" }]] as const) {
      expect((await call(name, input)).error).toContain("switched off");
    }
  });
});
