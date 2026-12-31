import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, moneyEntries, settings, users } from "@/db/schema";
import { setClaudeAccess } from "@/server/services/settings";
import * as splits from "@/server/services/splits";
import { freshDb, mcpClient, newToken } from "./helpers";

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
const PAYOUT = { name: "Payout", parts: [{ name: "Tax", percent: "30" }, { name: "Savings", percent: "50%" }] };
const WAGES = { name: "Wages", parts: [{ name: "Rent", amount: "200" }, { name: "tax", percent: 20 }, { name: "Spending", percent: 80 }] };

describe("split groups", () => {
  it("are made, changed, archived and brought back", () => {
    const { id } = splits.createSplitGroup(PAYOUT);
    expect(splits.listSplitGroups()).toEqual([{ id, name: "Payout", archived: false, parts: [{ name: "Tax", kind: "percent", value: 3000 }, { name: "Savings", kind: "percent", value: 5000 }] }]);
    splits.updateSplitGroup(id, { ...WAGES, name: "Big payout" });
    expect(splits.listSplitGroups()[0]).toMatchObject({ name: "Big payout", parts: [{ name: "Rent", kind: "fixed", value: 20_000 }, {}, {}] });
    splits.archiveSplitGroup(id, true);
    expect(splits.listSplitGroups()).toEqual([]);
    expect(() => splits.saveSplit({ groupId: id, amount: 10 })).toThrow("Big payout is archived.");
    expect(() => splits.createSplitGroup({ ...PAYOUT, name: "big payout" })).toThrow("exists already, archived");
    splits.archiveSplitGroup(id, false);
    expect(splits.listSplitGroups()).toHaveLength(1);
  });

  it("say what is wrong with them", () => {
    const parts = (...given: splits.SplitGroupInput["parts"]) => () => splits.createSplitGroup({ name: "X", parts: given });
    expect(parts()).toThrow("Add at least one part.");
    expect(parts({ name: "A", percent: 60 }, { name: "B", percent: 50 })).toThrow("The percentages come to 110%. Keep them to 100%.");
    expect(parts({ name: "A", percent: 60 }, { name: "a", percent: 10 })).toThrow("a is there twice.");
    expect(parts({ name: "A" })).toThrow("either a percentage or an amount");
    expect(parts({ name: "A", percent: 10, amount: 5 })).toThrow("either a percentage or an amount");
    expect(parts({ name: "A", percent: "" })).toThrow("Type a percentage");
    expect(parts({ name: "A", percent: 101 })).toThrow("Type a percentage");
    expect(parts({ name: "A", amount: "0" })).toThrow("above zero");
    expect(parts({ name: " ", percent: 10 })).toThrow("Give every part a name.");
    expect(parts({ name: "left over", percent: 10 })).toThrow("Pick another name");
  });

  it("open on the one picked last", () => {
    expect(splits.usualSplitGroup()).toBeNull();
    const first = splits.createSplitGroup(PAYOUT).id;
    const second = splits.createSplitGroup(WAGES).id;
    expect(splits.usualSplitGroup()).toBe(first);
    splits.pickSplitGroup(second);
    expect(splits.usualSplitGroup()).toBe(second);
    splits.archiveSplitGroup(second, true);
    expect(splits.usualSplitGroup()).toBe(first);
  });
});

describe("kept splits", () => {
  it("stay as they were when the group changes, and add up by part over the groups", () => {
    const payout = splits.createSplitGroup(PAYOUT).id;
    const wages = splits.createSplitGroup(WAGES).id;
    const kept = splits.saveSplit({ groupId: payout, amount: "1000" });
    splits.saveSplit({ groupId: wages, amount: "700" });
    splits.updateSplitGroup(payout, { name: "Payouts", parts: [{ name: "Tax", percent: 100 }] });
    expect(splits.listSavedSplits().at(-1)).toEqual({ ...kept, groupName: "Payouts", date: "2027-01-15", parts: [{ name: "Tax", minor: 30_000 }, { name: "Savings", minor: 50_000 }], leftMinor: 20_000 });
    expect(splits.splitYear()).toMatchObject({ year: "2027", amountMinor: 170_000, leftMinor: 20_000 });
    expect(splits.splitYear().parts.map(({ name, minor }) => [name.toLowerCase(), minor])).toEqual([["savings", 50_000], ["tax", 40_000], ["spending", 40_000], ["rent", 20_000]]);
    // Last year's are in the history, not in the total.
    expect(splits.splitYear("2028-01-01").amountMinor).toBe(0);
  });

  it("can be removed and brought back, and are never entries", () => {
    const { id } = splits.saveSplit({ groupId: splits.createSplitGroup(PAYOUT).id, amount: 10 });
    splits.deleteSavedSplit(id);
    expect(splits.listSavedSplits()).toEqual([]);
    expect(splits.splitYear().amountMinor).toBe(0);
    expect(() => splits.deleteSavedSplit(id)).toThrow("Unknown split.");
    splits.restoreSavedSplit(id);
    expect(splits.listSavedSplits()).toHaveLength(1);
    expect(getDb().select().from(moneyEntries).all()).toEqual([]);
  });
});

describe("Claude", () => {
  const logged = () => getDb().select().from(activityLog).all().map((one) => one.summary);

  it("sets a group up, splits with it, and keeps a split only when told to", async () => {
    expect((await call("split_amount", { amount: 10 })).error).toContain("save_split_group makes one");
    const { group } = await call("save_split_group", { name: "Payout", parts: [{ name: "Rent", amount: 200 }, { name: "Tax", percent: 12.5 }] });
    // What it reads is what it can send back.
    expect(group).toEqual({ id: group.id, name: "Payout", archived: false, parts: [{ name: "Rent", amount: 200 }, { name: "Tax", percent: 12.5 }] });
    expect((await call("save_split_group", { id: group.id, parts: group.parts })).group).toEqual(group);

    expect(await call("split_amount", { amount: 1000 })).toEqual({ group: "Payout", amount: "€1,000.00", parts: [{ name: "Rent", amount: "€200.00" }, { name: "Tax", amount: "€100.00" }], leftOver: "€700.00" });
    expect((await call("split_amount", { group: "payout", amount: 150 })).parts[0]).toEqual({ name: "Rent", amount: "€150.00", short: "€50.00" });
    expect((await call("list_splits")).kept).toEqual([]);

    const { split } = await call("save_split", { group: "Payout", amount: 1000 });
    expect(split).toMatchObject({ date: "2027-01-15", group: "Payout", amount: "€1,000.00", leftOver: "€700.00" });
    expect(await call("list_splits")).toMatchObject({ groups: [group], kept: [split], thisYear: { split: "€1,000.00", parts: [{ name: "Rent", amount: "€200.00" }, { name: "Tax", amount: "€100.00" }] } });
    await call("remove_split", { id: split.id });
    expect((await call("list_splits")).kept).toEqual([]);
    expect(logged()).toEqual(["Added the split group Payout", "Changed the split group Payout", "Kept a split of €1,000.00 by Payout", "Removed a split of €1,000.00 by Payout"]);
  });

  it("has to name the group when there are several, and can archive one", async () => {
    splits.createSplitGroup(PAYOUT);
    const { id } = splits.createSplitGroup(WAGES);
    expect((await call("split_amount", { amount: 10 })).error).toContain("Say which group. Groups: Payout, Wages.");
    expect((await call("split_amount", { group: "Rent", amount: 10 })).error).toContain("Unknown group “Rent”");
    expect((await call("save_split_group", { name: "Empty" })).error).toContain("needs a name and its parts");
    expect((await call("save_split_group", { id, name: "Payout" })).error).toContain("Payout exists already.");
    expect((await call("save_split_group", { id, archived: true })).group.archived).toBe(true);
    expect((await call("list_splits")).groups).toHaveLength(1);
    expect((await call("list_splits", { archived: true })).groups).toHaveLength(2);
    expect((await call("split_amount", { amount: 10 })).group).toBe("Payout");
    expect((await call("save_split_group", { id, archived: false })).group.archived).toBe(false);
  });

  it("needs its Money switch, and a token that may write", async () => {
    splits.createSplitGroup(PAYOUT);
    client = await mcpClient(newToken("read"));
    expect((await call("split_amount", { amount: 10 })).group).toBe("Payout");
    expect((await client.listTools()).tools.map((tool) => tool.name).filter((name) => name.includes("split"))).toEqual(["list_splits", "split_amount"]);
    setClaudeAccess(userId, "money", false);
    expect((await call("split_amount", { amount: 10 })).error).toBeTruthy();
  });
});
