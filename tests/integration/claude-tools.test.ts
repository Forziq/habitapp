import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, brainItems, settings, users } from "@/db/schema";
import * as brain from "@/server/services/brain";
import * as money from "@/server/services/money";
import * as people from "@/server/services/people";
import { setClaudeAccess } from "@/server/services/settings";
import { freshDb, mcpClient, newToken } from "./helpers";

/** The whole tool list is read into every chat. */
const LIST_LIMIT = 150_000;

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
  it("fit in a chat", async () => {
    const { tools } = await client.listTools();
    expect(JSON.stringify(tools).length).toBeLessThan(LIST_LIMIT);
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
    for (const module of ["money", "tasks", "people", "brain"] as const) setClaudeAccess(userId, module, false);
    for (const [name, input] of [["update_money_entry", { id: 1, amount: 1 }], ["list_subscriptions", {}], ["save_subscription", { id: 1, ended: true }], ["add_task_list", { name: "x" }], ["update_person", { id: 1, name: "x" }], ["update_brain_item", { id: 1, text: "x" }]] as const) {
      expect((await call(name, input)).error).toContain("switched off");
    }
  });
});
