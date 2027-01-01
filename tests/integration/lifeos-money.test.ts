import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as exportFile } from "@/app/api/money/export/route";
import { getDb } from "@/db/client";
import { activityLog, moneyEntries, settings, users } from "@/db/schema";
import { exportUrl } from "@/server/media-links";
import { moneyPdf, printable } from "@/server/money-pdf";
import * as money from "@/server/services/money";
import { moneyCharts } from "@/server/services/money-charts";
import { addCategories, categoryItems, updateCategory } from "@/server/services/money-categories";
import { exportFileName, moneyCsv, moneyExport } from "@/server/services/money-export";
import { setClaudeAccess } from "@/server/services/settings";
import * as subscriptions from "@/server/services/subscriptions";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

vi.mock("@/server/auth/session", () => ({ getCurrentUser: async () => null }));
const sent = vi.hoisted(() => [] as { title: string; tag: string }[]);
vi.mock("@/server/push", () => ({
  pushEnabled: () => true,
  sendToAllDevices: async (message: { title: string; tag: string }) => {
    sent.push(message);
    return { sent: 1, failed: 0, removed: 0 };
  },
}));
const { runTick } = await import("@/server/scheduler");

// Wed 16 Dec 2026, noon in Dublin (GMT).
const TODAY = "2026-12-16";
const PERSONAL = 1;
const at = (iso: string) => vi.setSystemTime(new Date(iso));
let ownerId: number;

beforeEach(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
  freshDb();
  sent.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-12-16T12:00:00Z");
  ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId, morningOn: false }).run();
});
afterEach(() => vi.useRealTimers());

const add = (amount: string | number, input: Partial<money.EntryInput> = {}) =>
  money.createEntry({ kind: "expense", amount, currency: "EUR", listId: PERSONAL, date: TODAY, note: "", ...input });
const subscribe = (input: Partial<subscriptions.SubscriptionInput> = {}) =>
  subscriptions.createSubscription({ name: "Netflix", amount: "12.99", currency: "EUR", cadence: "monthly", nextRenewal: "2026-12-31", remind: true, listId: PERSONAL, ...input });
const text = (result: unknown) => (result as { content: { text: string }[] }).content[0].text;

describe("lists", () => {
  it("start with Personal, and take new ones, in order", () => {
    const trading = money.createMoneyList({ name: " Trading ", colour: "violet" }).id;
    expect(money.moneyListItems()).toEqual([
      { id: PERSONAL, name: "Personal", colour: "cobalt", archived: false, countsAsProfit: false },
      { id: trading, name: "Trading", colour: "violet", archived: false, countsAsProfit: false },
    ]);
    money.reorderMoneyLists([trading, PERSONAL]);
    money.updateMoneyList(trading, { name: "Practice", colour: "berry" });
    expect(money.moneyListItems().map((list) => list.name)).toEqual(["Practice", "Personal"]);
    expect(() => money.createMoneyList({ name: "personal", colour: "berry" })).toThrow("Personal exists already.");
    expect(() => money.createMoneyList({ name: " ", colour: "berry" })).toThrow("Give the list a name.");
  });

  it("can be archived, except the last one and one with a subscription", () => {
    expect(() => money.archiveMoneyList(PERSONAL, true)).toThrow("Keep at least one list.");
    const side = money.createMoneyList({ name: "Side project", colour: "violet" }).id;
    const domain = subscribe({ name: "Domain", listId: side }).id;
    expect(() => money.archiveMoneyList(side, true)).toThrow("Domain still renews in this list.");
    subscriptions.deleteSubscription(domain);
    const entry = add(10, { listId: side });
    money.archiveMoneyList(side, true);
    expect(money.moneyListItems().map((list) => list.id)).toEqual([PERSONAL]);
    // It keeps its entries: they can be changed, but no new ones go in.
    money.updateEntry(entry.id, { kind: "expense", amount: 11, currency: "EUR", listId: side, date: TODAY, note: "Hosting" });
    expect(() => add(1, { listId: side })).toThrow("Side project is archived.");
    expect(money.moneyMonth("2026-12").total.expense).toBe(1100);
    expect(money.usualListId()).toBe(PERSONAL);
  });
});

describe("entries", () => {
  it("read an amount however it's typed, and refuse what isn't one", () => {
    expect(["23.40", "€23,40", "1,234.5", 7, 0.1 + 0.2].map((value) => add(value).amountMinor)).toEqual([2340, 2340, 123450, 700, 30]);
    expect(() => add("")).toThrow("Type an amount");
    expect(() => add("lots")).toThrow("Type an amount");
    expect(() => add(0)).toThrow("above zero");
    expect(() => add("-5")).toThrow("above zero");
    expect(() => add("0.001")).toThrow("above zero");
    expect(() => add("100000000")).toThrow("too large");
    expect(() => add("99999999999999999999")).toThrow("Type an amount");
    expect(() => add(1, { date: "2026-12-17" })).toThrow("hasn't come yet");
    expect(() => add(1, { listId: 99 })).toThrow("Unknown list.");
  });

  it("can be changed, deleted and brought back", () => {
    const { id } = add("5");
    money.updateEntry(id, { kind: "income", amount: "6.50", currency: "USD", listId: PERSONAL, date: "2026-12-01", note: "Refund" });
    expect(money.getEntry(id)).toMatchObject({ kind: "income", amountMinor: 650, currency: "USD", date: "2026-12-01", note: "Refund", listName: "Personal", fromSubscription: false });
    money.deleteEntry(id);
    expect(money.entriesBetween({ from: "2026-01-01", to: "2026-12-31" })).toEqual([]);
    expect(() => money.deleteEntry(id)).toThrow("Unknown entry.");
    money.restoreEntry(id);
    expect(money.getEntry(id).note).toBe("Refund");
  });

  it("belong to the app's day after midnight, and may take the calendar's", () => {
    at("2026-12-17T01:30:00Z");
    add(4);
    expect(money.spentToday().minor).toBe(400);
    expect(add(5, { date: "2026-12-17" }).date).toBe("2026-12-17");
  });
});

describe("a month", () => {
  it("adds up one currency and keeps the others apart", () => {
    const trading = money.createMoneyList({ name: "Trading", colour: "violet" }).id;
    add("640", { kind: "income", date: "2026-12-01", note: "Wages" });
    add("23.40", { note: "Groceries" });
    add("6.60", { note: "groceries", date: "2026-12-02" });
    add("45", { listId: trading, note: "Data feed", date: "2026-12-08" });
    add("20", { listId: trading, currency: "USD", date: "2026-12-08" });
    add("99", { date: "2026-11-30" });
    const month = money.moneyMonth("2026-12");
    expect(month.total).toEqual({ currency: "EUR", expense: 7500, income: 64000 });
    expect(month.others).toEqual([{ currency: "USD", expense: 2000, income: 0 }]);
    expect(month.entries.map((entry) => entry.date)).toEqual(["2026-12-16", "2026-12-08", "2026-12-08", "2026-12-02", "2026-12-01"]);
    expect(money.moneyMonth("2026-12", PERSONAL).total.expense).toBe(3000);
  });
});

describe("what it was for", () => {
  const categoryOf = (id: number) => money.getEntry(id).category;

  it("is kept for expenses only, and carried over to the next entry with the same note", () => {
    const first = add("23.40", { note: "Tesco", category: "groceries" }).id;
    expect(categoryOf(first)).toBe("groceries");
    expect(categoryOf(add("9", { note: " tesco" }).id)).toBe("groceries");
    expect(categoryOf(add("9", { note: "Tesco", category: null }).id)).toBeNull();
    expect(categoryOf(add("9", { note: "Lidl" }).id)).toBeNull();
    expect(categoryOf(add("9", { note: "Tesco", kind: "income", category: "groceries" }).id)).toBeNull();
    // Filed differently since: the latest answer counts.
    at("2026-12-16T12:05:00Z");
    money.categoriseEntries([{ id: first, category: "other" }]);
    expect(categoryOf(add("9", { note: "Tesco" }).id)).toBe("other");
  });

  it("stays when an entry is edited without a word about it, and goes when it turns into income", () => {
    const { id } = add("9", { note: "Bus", category: "transport" });
    const values = { kind: "expense", amount: "10", currency: "EUR", listId: PERSONAL, date: TODAY, note: "Bus" } as const;
    money.updateEntry(id, values);
    expect(categoryOf(id)).toBe("transport");
    money.updateEntry(id, { ...values, kind: "income" });
    expect(categoryOf(id)).toBeNull();
  });

  it("is subscriptions for what a subscription adds", () => {
    subscribe({ nextRenewal: TODAY });
    subscriptions.recordRenewals(TODAY);
    expect(money.entriesBetween({ from: TODAY, to: TODAY })[0].category).toBe("subscriptions");
  });

  it("can be said through the API, all or none, and asked for", async () => {
    const token = newToken("write");
    const [a, b] = [add("9", { note: "Zara" }).id, add("4", { note: "Coffee" }).id];
    const wages = add("640", { kind: "income", note: "Wages" }).id;
    const call = (entries: unknown) => rest("POST", "/money/entries/categories", { token, body: { entries } });
    expect((await call([{ id: a, category: "shopping" }, { id: wages, category: "other" }])).status).toBe(400);
    expect(categoryOf(a)).toBeNull();
    expect((await call([{ id: a, category: "shopping" }])).status).toBe(200);
    expect(money.listEntryLines({ category: "none", limit: 50 }).entries.map((entry) => entry.id)).toEqual([b]);
    expect(money.listEntryLines({ category: "shopping", limit: 50 }).entries[0].line).toBe("16 Dec: €9.00 Zara (Personal, shopping)");
    expect(money.summariseMoney({}).categories).toEqual([{ category: "shopping", spent: "€9.00" }, { category: null, spent: "€4.00" }]);
  });
});

describe("categories", () => {
  const keys = () => categoryItems().map((one) => one.key);
  const craft = { name: "Craft & hobby", help: "Wool, paint, model kits." };

  it("can be added, before Other, and take expenses by key or name", () => {
    expect(addCategories([craft, { name: "Pets", help: "Food and the vet.", icon: "pet" }])).toEqual([
      { key: "craft_hobby", ...craft, icon: "tag", tone: "slate" },
      { key: "pets", name: "Pets", help: "Food and the vet.", icon: "pet", tone: "slate" },
    ]);
    expect(keys().slice(-4)).toEqual(["investing", "craft_hobby", "pets", "other"]);
    const entry = add("12", { note: "Wool shop", category: "craft & HOBBY" });
    expect(entry).toMatchObject({ category: "craft_hobby", categoryName: "Craft & hobby", categoryIcon: "tag" });
    expect(money.entryLine(entry)).toBe("16 Dec: €12.00 Wool shop (Personal, craft & hobby)");
    expect(money.summariseMoney({}).categories).toEqual([{ category: "craft_hobby", spent: "€12.00" }]);
    expect(moneyCharts({ month: "2026-12", today: TODAY, currency: "EUR" }).categories).toMatchObject([{ category: { key: "craft_hobby" }, minor: 1200 }]);
  });

  it("are never there twice, and none is made by a typo", () => {
    const before = keys();
    const refused = (name: string) => expect(() => addCategories([craft, { name, help: "x" }]));
    refused("eating out").toThrow("“eating out” is too close to Eating out (eating_out), which is there already.");
    refused("Eating-Out").toThrow("too close to Eating out");
    refused("craft hobby").toThrow("too close to Craft & hobby");
    refused("None").toThrow("can’t be a category’s name");
    refused("!!").toThrow("can’t be a category’s name");
    refused(" ").toThrow("Give the category a name.");
    expect(keys()).toEqual(before);
    expect(() => add("5", { category: "grocery" })).toThrow("Unknown category “grocery”. Categories: groceries, eating_out,");
    expect(() => money.listEntryLines({ category: "grocery", limit: 50 })).toThrow("Unknown category");
  });

  it("can be renamed, and archived once they're empty", () => {
    addCategories([craft]);
    const { id } = add("12", { category: "craft_hobby" });
    const gone = add("3", { category: "craft_hobby" }).id;
    money.deleteEntry(gone);
    expect(updateCategory("craft_hobby", { name: "Making things" })).toEqual({ key: "craft_hobby", name: "Making things", help: craft.help, icon: "tag", tone: "slate" });
    expect(money.getEntry(id).categoryName).toBe("Making things");
    expect(() => updateCategory("craft_hobby", { name: "Fun" })).toThrow("too close to Fun");
    expect(() => updateCategory("craft_hobby", { archived: true })).toThrow("Making things still has 1 expense. Move it to another category first.");
    expect(() => updateCategory("subscriptions", { archived: true })).toThrow("so it stays");
    expect(() => updateCategory("nothing", {})).toThrow("Unknown category");
    money.categoriseEntries([{ id, category: "fun" }]);
    updateCategory("craft_hobby", { archived: true });
    expect(keys()).not.toContain("craft_hobby");
    expect(() => add("5", { category: "craft_hobby" })).toThrow("Unknown category");
    // What was deleted is asked about again when it's back.
    money.restoreEntry(gone);
    expect(money.getEntry(gone).category).toBeNull();
    // Added again, it's the same one.
    expect(addCategories([{ name: "Making things", help: "Wool." }])).toMatchObject([{ key: "craft_hobby", help: "Wool." }]);
  });

  it("let Claude split one up with new ones", async () => {
    const [wool, vet, stamps] = ["Wool shop", "Vet", "Stamps"].map((note) => add("10", { note, category: "other" }).id);
    const client = await mcpClient(newToken("write"));
    const call = async (name: string, args = {}) => JSON.parse(text(await client.callTool({ name, arguments: args })));
    expect((await call("list_money", { category: "other" })).entries).toHaveLength(3);
    const { categories } = await call("add_money_categories", { categories: [craft, { name: "Pets", help: "Food and the vet.", icon: "pet" }] });
    expect(categories.map((one: { key: string }) => one.key)).toEqual(["craft_hobby", "pets"]);
    await call("categorise_money", { entries: [{ id: wool, category: "craft_hobby" }, { id: vet, category: "Pets" }] });
    expect((await call("list_money", { category: "other" })).entries).toEqual([{ id: stamps, line: "16 Dec: €10.00 Stamps (Personal, other)", profit: false, profitSaidBy: null }]);
    // The same shop goes to the new one from now on.
    expect(add("4", { note: "vet" }).category).toBe("pets");
    expect((await call("update_money_category", { key: "pets", name: "Cat" })).category).toMatchObject({ key: "pets", name: "Cat" });
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(["Added the categories Craft & hobby, Pets", "Sorted 2 money entries", "Changed the category Cat"]);
    expect((await rest("POST", "/money/categories", { token: newToken("read"), body: { categories: [{ name: "Gifts", help: "x" }] } })).status).toBe(403);
    expect((await rest("PATCH", "/money/categories/pets", { token: newToken("write"), body: { icon: "heart" } })).body.category.icon).toBe("heart");
  });
});

describe("the charts", () => {
  const charts = (month = "2026-12", listId?: number) => moneyCharts({ month, today: TODAY, currency: "EUR", listId });

  it("add up day by day, against the whole of last month", () => {
    add("10", { date: "2026-11-02", category: "groceries" });
    add("30", { date: "2026-11-20", category: "groceries" });
    add("5", { date: "2026-12-01", category: "groceries" });
    add("7", { date: "2026-12-16" });
    add("99", { date: "2026-12-16", currency: "USD" });
    const { pace, paceBefore, categories, months } = charts();
    expect(pace).toHaveLength(17);
    expect([pace[0], pace[1], pace[15], pace[16]]).toEqual([0, 500, 500, 1200]);
    expect([paceBefore?.length, paceBefore?.[16], paceBefore?.[30]]).toEqual([31, 1000, 4000]);
    // Only what had gone by the 16th last month.
    expect(categories).toEqual([{ category: null, minor: 700, before: 0 }, { category: expect.objectContaining({ key: "groceries", name: "Groceries", tone: "cobalt" }), minor: 500, before: 1000 }]);
    expect(months.map((one) => one.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months.slice(-2).map((one) => one.expense)).toEqual([4000, 1200]);
    // A month that's over runs to its end.
    expect(charts("2026-11").pace).toHaveLength(31);
  });

  it("compare with nothing when last month's first week wasn't written down", () => {
    add("10", { date: "2026-11-20" });
    add("5", { date: "2026-12-01" });
    const { paceBefore, categories } = charts();
    expect(paceBefore).toBeNull();
    expect(categories[0].before).toBeNull();
  });
});

describe("spent today", () => {
  it("is measured against an average day once there's a week to go on", () => {
    expect(money.spentToday()).toMatchObject({ active: false, minor: 0, usualMinor: null });
    add("30", { date: "2026-12-10" });
    add("12");
    add("500", { kind: "income" });
    expect(money.spentToday()).toMatchObject({ active: true, minor: 1200, entries: 1, usualMinor: null });
    add("40", { date: "2026-12-06" });
    expect(money.spentToday().usualMinor).toBe(700);
    // Only the last 30 days count.
    add("9000", { date: "2026-11-01" });
    expect(money.spentToday().usualMinor).toBe(Math.round(7000 / 30));
  });
});

describe("subscriptions", () => {
  it("add an expense on renewal day and move on, also for days the server was off", () => {
    const { id } = subscribe();
    expect(subscriptions.recordRenewals()).toBe(0);
    at("2027-03-31T12:00:00Z");
    expect(subscriptions.recordRenewals()).toBe(4);
    expect(subscriptions.recordRenewals()).toBe(0);
    expect(money.entriesBetween({ from: "2026-12-01", to: "2027-12-31" }).map((entry) => [entry.date, entry.amountMinor, entry.note, entry.fromSubscription])).toEqual([
      ["2027-03-31", 1299, "Netflix", true],
      ["2027-02-28", 1299, "Netflix", true],
      ["2027-01-31", 1299, "Netflix", true],
      ["2026-12-31", 1299, "Netflix", true],
    ]);
    expect(subscriptions.listSubscriptions()).toMatchObject([{ id, nextRenewal: "2027-04-30" }]);
  });

  it("add today's at once, and stop when deleted", () => {
    const { id } = subscribe({ cadence: "weekly", nextRenewal: TODAY });
    expect(money.spentToday().minor).toBe(1299);
    subscriptions.deleteSubscription(id);
    at("2027-01-20T12:00:00Z");
    expect(subscriptions.recordRenewals()).toBe(0);
    expect(getDb().select().from(moneyEntries).all()).toHaveLength(1);
  });

  it("keep their day when only the price changes", () => {
    const { id } = subscribe();
    at("2027-02-28T12:00:00Z");
    subscriptions.recordRenewals();
    const [{ nextRenewal }] = subscriptions.listSubscriptions();
    expect(nextRenewal).toBe("2027-03-31");
    subscriptions.updateSubscription(id, { name: "Netflix", amount: 15, currency: "EUR", cadence: "monthly", nextRenewal, remind: false, listId: PERSONAL });
    expect(() => subscriptions.updateSubscription(id, { name: "Netflix", amount: 15, currency: "EUR", cadence: "monthly", nextRenewal: "2027-01-01", remind: false, listId: PERSONAL })).toThrow("can't be in the past");
    at("2027-04-30T12:00:00Z");
    subscriptions.recordRenewals();
    expect(subscriptions.listSubscriptions()[0].nextRenewal).toBe("2027-05-31");
  });

  it("remind once, two days before, unless it's switched off", async () => {
    subscribe();
    subscribe({ name: "Quiet", remind: false });
    at("2026-12-29T09:00:00Z");
    await runTick();
    await runTick();
    expect(sent).toMatchObject([{ tag: "renewal:2026-12-31", title: "Netflix renews in 2 days" }]);
  });

  it("remind as many days before as he set", async () => {
    subscribe();
    await rest("PATCH", "/settings", { token: newToken("write"), body: { renewalDays: 1 } });
    at("2026-12-29T09:00:00Z");
    await runTick();
    at("2026-12-30T09:00:00Z");
    await runTick();
    expect(sent).toMatchObject([{ tag: "renewal:2026-12-31", title: "Netflix renews tomorrow" }]);
  });
});

describe("suggested subscriptions", () => {
  const claude = () => {
    for (const date of ["2026-09-20", "2026-10-20", "2026-11-20"]) add("22.14", { date, note: "Claude" });
    for (const date of ["2026-10-05", "2026-11-05", "2026-12-05"]) add("3.99", { date, note: "Apple" });
    for (const date of ["2026-09-18", "2026-10-18", "2026-11-18"]) add("2.99", { date, note: "Apple" });
  };
  const names = () => subscriptions.suggestedSubscriptions().map(({ name, amountMinor }) => `${name} ${amountMinor}`);

  it("are added one by one, without adding what is there again", () => {
    claude();
    expect(names()).toEqual(["Claude 2214", "Apple 399", "Apple 299"]);
    const before = getDb().select().from(moneyEntries).all().length;
    const [first, second] = subscriptions.suggestedSubscriptions();
    expect(first.nextRenewal).toBe("2026-12-20");
    for (const { name, amountMinor, nextRenewal } of [first, second]) subscribe({ name, amount: amountMinor / 100, nextRenewal });
    // The other Apple is still a question.
    expect(names()).toEqual(["Apple 299"]);
    expect(getDb().select().from(moneyEntries).all()).toHaveLength(before);
    at("2026-12-20T12:00:00Z");
    subscriptions.recordRenewals();
    expect(money.entriesBetween({ from: "2026-12-20", to: "2026-12-20" }).map((entry) => entry.note)).toEqual(["Claude"]);
  });

  it("stay away once he says it isn't one, until he takes that back", () => {
    claude();
    const apple = { name: "Apple", amount: 2.99, currency: "EUR" as const };
    subscriptions.refuseSuggestion(apple);
    expect(names()).toEqual(["Claude 2214", "Apple 399"]);
    expect(() => subscriptions.refuseSuggestion(apple)).toThrow("isn't suggested any more");
    subscriptions.unrefuseSuggestion(apple);
    expect(names()).toHaveLength(3);
  });

  it("are there for Claude", async () => {
    claude();
    const token = newToken("write");
    expect((await rest("GET", "/money/subscriptions", { token })).body.suggested[0]).toEqual({ name: "Claude", amount: "€22.14", times: 3, lastPaid: "2026-11-20", nextRenewal: "2026-12-20" });
    expect((await rest("POST", "/money/subscriptions/refuse", { token, body: { name: "claude", amount: 22.14 } })).body).toEqual({ name: "Claude" });
    expect(names()).toEqual(["Apple 399", "Apple 299"]);
  });
});

describe("export", () => {
  function twoMonths() {
    const list = money.createMoneyList({ name: "Side project / Țest", colour: "violet" }).id;
    add("1000", { listId: list, kind: "income", date: "2026-11-03", note: "Invoice 12, paid" });
    add("20.5", { listId: list, date: "2026-11-20", note: 'The "big" server' });
    add("4", { listId: list, date: "2026-12-01", note: "=1+1" });
    add("9", { listId: list, date: "2026-12-02", currency: "USD" });
    add("77", { date: "2026-12-02" });
    return moneyExport({ listId: list, from: "2026-11-01", to: "2026-12-31" });
  }

  it("has every entry of the list as CSV, oldest first", () => {
    const data = twoMonths();
    expect(moneyCsv(data)).toBe(
      [
        "Date,Description,List,Income,Expense,Currency",
        '2026-11-03,"Invoice 12, paid",Side project / Țest,1000.00,,EUR',
        '2026-11-20,"The ""big"" server",Side project / Țest,,20.50,EUR',
        "2026-12-01,'=1+1,Side project / Țest,,4.00,EUR",
        "2026-12-02,,Side project / Țest,,9.00,USD",
        "",
      ].join("\r\n"),
    );
    expect(exportFileName(data, "csv")).toBe("side-project-test-2026-11-01-to-2026-12-31.csv");
  });

  it("adds up by currency and by month", () => {
    expect(twoMonths().totals).toEqual([
      { currency: "EUR", income: 100000, expense: 2450, months: [{ month: "2026-11", income: 100000, expense: 2050 }, { month: "2026-12", income: 0, expense: 400 }] },
      { currency: "USD", income: 0, expense: 900, months: [{ month: "2026-12", income: 0, expense: 900 }] },
    ]);
    expect(() => moneyExport({ listId: PERSONAL, from: "2026-12-02", to: "2026-12-01" })).toThrow("ends before it starts");
    expect(() => moneyExport({ listId: PERSONAL, from: "2000-01-01", to: "2026-12-01" })).toThrow("ten years");
  });

  it("makes a PDF, also of nothing, of letters its font lacks and of more months than a page holds", async () => {
    const pdf = await PDFDocument.load(await moneyPdf(twoMonths()));
    expect(pdf.getPageCount()).toBe(1);
    // Letters without their accent where the font has none.
    expect(pdf.getTitle()).toBe("Side project / Test, 1 Nov 2026 to 31 Dec 2026");
    const known = { getCharacterSet: () => [..."abcETt?-€ é"].map((letter) => letter.codePointAt(0)!) };
    expect(printable("Țe−🎬€é", known)).toBe("T?-?€é");

    expect((await PDFDocument.load(await moneyPdf(moneyExport({ listId: PERSONAL, from: "2020-01-01", to: "2020-12-31" })))).getPageCount()).toBe(1);
    for (let year = 2020; year < 2025; year++) for (let month = 1; month <= 12; month++) add(1, { date: `${year}-${String(month).padStart(2, "0")}-05` });
    expect((await PDFDocument.load(await moneyPdf(moneyExport({ listId: PERSONAL, from: "2020-01-01", to: "2025-01-01" })))).getPageCount()).toBe(3);
  });

  it("downloads through a signed link for ten minutes, and otherwise needs signing in", async () => {
    add("23.40", { note: "Groceries" });
    const params = { listId: PERSONAL, from: "2026-12-01", to: TODAY, format: "csv" };
    const get = (path: string) => exportFile(new Request(new URL(path, "http://localhost:3000")));
    const url = exportUrl(params);
    const csv = await get(url);
    expect(csv.headers.get("content-disposition")).toBe('attachment; filename="personal-2026-12-01-to-2026-12-16.csv"');
    expect(Buffer.from(await csv.arrayBuffer()).toString("utf8")).toBe("\uFEFFDate,Description,List,Income,Expense,Currency\r\n2026-12-16,Groceries,Personal,,23.40,EUR\r\n");
    const pdf = await get(exportUrl({ ...params, format: "pdf" }));
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect((await get(url.replace("list=1", "list=2"))).status).toBe(401);
    expect((await get(url.replace("format=csv", "format=pdf"))).status).toBe(401);
    expect((await get(url.replace(/&sig=.*/, ""))).status).toBe(401);
    expect((await get(exportUrl({ ...params, format: "xls" }))).status).toBe(400);
    expect((await get(exportUrl({ ...params, listId: 9 }))).status).toBe(404);
    at("2026-12-16T12:12:00Z");
    expect((await get(url)).status).toBe(401);
  });
});

describe("the API and Claude", () => {
  it("adds to the list used last, logs it, and answers Siri", async () => {
    const token = newToken("write");
    const trading = money.createMoneyList({ name: "Trading", colour: "violet" }).id;
    add(1, { listId: trading });
    const created = await rest("POST", "/money/entries", { token, body: { amount: "23,40", note: "Data feed" } });
    expect(created).toMatchObject({ status: 200, body: { entry: { kind: "expense", amount: "€23.40", date: TODAY, note: "Data feed", list: "Trading" } } });
    expect(getDb().select().from(activityLog).all()).toMatchObject([{ action: "create", entity: "money", entityId: created.body.entry.id, summary: "Added €23.40 spent to Trading" }]);
    const said = await rest("POST", "/money/entries", { token, body: { amount: 5, kind: "income", list: "personal" }, headers: { accept: "text/plain" } });
    expect(said.body).toBe("Added €5.00 to Personal.");
    expect(await rest("POST", "/money/entries", { token, body: { amount: 5, list: "Holiday" } })).toMatchObject({ status: 400, body: { error: { message: "Unknown list “Holiday”. Lists: Personal, Trading." } } });
    expect((await rest("POST", "/money/entries", { token: newToken("read"), body: { amount: 5 } })).status).toBe(403);
  });

  it("lists compact rows and says when there are more", async () => {
    const token = newToken("read");
    add("23.40", { note: "Groceries" });
    const last = add("320", { kind: "income", note: "Wages" });
    add("5", { date: "2026-11-02" });
    expect((await rest("GET", "/money/entries?limit=1", { token })).body).toEqual({ from: "2026-12-01", to: TODAY, entries: [{ id: last.id, line: "16 Dec: +€320.00 Wages (Personal)", profit: false, profitSaidBy: null }], more: true });
    expect((await rest("GET", "/money/entries?search=GROC", { token })).body).toMatchObject({ entries: [{ line: "16 Dec: €23.40 Groceries (Personal)" }], more: false });
    expect((await rest("GET", "/money/entries?from=2026-11-01&to=2026-11-30", { token })).body.entries).toHaveLength(1);
  });

  it("sums up and exports through MCP, until Money is switched off", async () => {
    add("23.40", { note: "Groceries" });
    add("100", { kind: "income" });
    subscribe();
    subscribe({ name: "Domain", cadence: "yearly", nextRenewal: "2027-06-01" });
    const client = await mcpClient(newToken("read"));
    const call = async (name: string, args = {}) => text(await client.callTool({ name, arguments: args }));
    expect(JSON.parse(await call("money_summary"))).toEqual({
      from: "2026-12-01",
      to: TODAY,
      totals: [{ currency: "EUR", spent: "€23.40", cameIn: "€100.00", net: "€76.60" }],
      categories: [{ category: null, spent: "€23.40" }],
      categoryChoices: expect.arrayContaining([{ key: "other", name: "Other", help: expect.any(String) }]),
      profit: [],
      lists: [{ name: "Personal", countsAsProfit: false, totals: [{ currency: "EUR", spent: "€23.40", cameIn: "€100.00", net: "€76.60" }] }],
      renewals: [{ name: "Netflix", amount: "€12.99", date: "2026-12-31", cadence: "monthly", list: "Personal" }],
    });
    const exported = JSON.parse(await call("export_money_list", { list: "Personal", from: "2026-12-01", to: TODAY, format: "pdf" }));
    expect(exported).toMatchObject({ entries: 2, csv: null, totals: [{ net: "€76.60" }] });
    const file = await exportFile(new Request(exported.url));
    expect(file.headers.get("content-type")).toBe("application/pdf");
    setClaudeAccess(ownerId, "money", false);
    expect(await call("money_summary")).toContain("Claude's access to Money is switched off");
  });
});
