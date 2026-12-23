import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { activityLog, moneyEntries, settings, users } from "@/db/schema";
import * as money from "@/server/services/money";
import { addCategories } from "@/server/services/money-categories";
import { importStatement, previewStatement, removeImported } from "@/server/services/statement-import";
import { createSubscription } from "@/server/services/subscriptions";
import { freshDb, mcpClient, newToken, rest } from "./helpers";

const PERSONAL = 1;
beforeEach(() => {
  freshDb();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  const ownerId = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get().id;
  getDb().insert(settings).values({ userId: ownerId }).run();
});
afterEach(() => vi.useRealTimers());

type Row = [date: string, note: string, amount: string];
const statement = (...rows: Row[]) => ["Started Date,Description,Amount,Currency,State", ...rows.map(([date, note, amount]) => `${date} 12:00:00,${note},${amount},EUR,COMPLETED`)].join("\n");
const add = (date: string, amount: string) => money.createEntry({ kind: "expense", amount, currency: "EUR", listId: PERSONAL, date, note: "By hand" });
const reasons = (csv: string) => Object.fromEntries(previewStatement(csv).lines.map((line) => [line.row, line.leftOut]));
const all = () => money.entriesBetween({ from: "2020-01-01", to: "2030-01-01" });

describe("what is in Money already", () => {
  it("is left out once per entry: a second coffee at the same price is new", () => {
    add("2026-12-01", "3.80");
    expect(reasons(statement(["2026-12-01", "Coffee", "-3.80"], ["2026-12-01", "Coffee", "-3.80"]))).toEqual({ 2: "recorded", 3: null });
  });

  it("may be a day apart, and the same day wins", () => {
    add("2026-12-02", "5");
    add("2026-12-10", "7");
    expect(reasons(statement(["2026-12-01", "A", "-5"], ["2026-12-02", "B", "-5"], ["2026-12-11", "C", "-7"], ["2026-12-08", "D", "-7"], ["2026-12-10", "E", "7"]))).toEqual({ 2: null, 3: "recorded", 4: "recorded", 5: null, 6: null });
  });

  it("knows a subscription the bank took a few days later", () => {
    vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
    createSubscription({ name: "Netflix", amount: "12.99", currency: "EUR", cadence: "monthly", nextRenewal: "2026-12-10", remind: false, listId: PERSONAL });
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    expect(all()).toMatchObject([{ note: "Netflix", date: "2026-12-10" }]);
    expect(reasons(statement(["2026-12-13", "NETFLIX.COM", "-12.99"]))).toEqual({ 2: "recorded" });
  });
});

describe("importing", () => {
  const csv = statement(["2026-11-01", "Tesco", "-23.40"], ["2026-11-03", "Print Shop Ltd", "640"], ["2026-12-20", "From the future", "-1"]);

  it("adds what's new, and nothing the second time", () => {
    expect(previewStatement(csv).problems).toEqual([{ row: 4, error: "That day hasn’t come yet." }]);
    expect(all()).toEqual([]);
    expect(importStatement({ csv, listId: PERSONAL }).ids).toHaveLength(2);
    expect(all()).toMatchObject([
      { note: "Print Shop Ltd", kind: "income", amountMinor: 64000, date: "2026-11-03", readBy: null },
      { note: "Tesco", kind: "expense", amountMinor: 2340, date: "2026-11-01", listName: "Personal" },
    ]);
    expect(() => importStatement({ csv, listId: PERSONAL })).toThrow("nothing new");
  });

  it("can take only some rows, also one that was left out", () => {
    add("2026-11-01", "23.40");
    expect(importStatement({ csv, listId: PERSONAL, rows: [2] }).ids).toHaveLength(1);
    expect(all()).toHaveLength(2);
    expect(() => importStatement({ csv, listId: PERSONAL, rows: [2, 99] })).toThrow("aren’t in the file");
    const lei = "Date,Description,Amount,Currency\n2026-11-01,Kaufland,-5,RON";
    expect(() => importStatement({ csv: lei, listId: PERSONAL, rows: [2] })).toThrow("can’t be an entry");
  });

  it("can be taken out again, and leaves other entries alone", () => {
    const mine = add("2026-12-01", "5");
    removeImported(importStatement({ csv, listId: PERSONAL }).ids);
    expect(all().map((entry) => entry.id)).toEqual([mine.id]);
  });

  it("refuses an archived list and a file that is too long", () => {
    const side = money.createMoneyList({ name: "Side", colour: "violet" }).id;
    money.archiveMoneyList(side, true);
    expect(() => importStatement({ csv, listId: side })).toThrow("Side is archived.");
    expect(() => previewStatement(statement(...Array.from({ length: 5001 }, (): Row => ["2026-11-01", "A", "-1"])))).toThrow("At most 5000 rows");
    expect(() => previewStatement("")).toThrow("The file is empty.");
  });

  it("handles a year of payments in good time", () => {
    const year = statement(...Array.from({ length: 5000 }, (_, i): Row => [`2026-${String((i % 11) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, `Shop ${i}`, `-${(i % 90) + 1}`]));
    const start = performance.now();
    expect(importStatement({ csv: year, listId: PERSONAL }).ids).toHaveLength(5000);
    expect(previewStatement(year).lines.every((line) => line.leftOut === "recorded")).toBe(true);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe("over MCP and REST", () => {
  const csv = statement(["2026-11-01", "Tesco", "-23.40"], ["2026-11-03", "Lunch", "-8.50"]);

  it("previews first, then adds, and never logs what was in it", async () => {
    const client = await mcpClient(newToken("write"));
    const call = async (args: object) => JSON.parse(((await client.callTool({ name: "import_bank_statement", arguments: { csv, ...args } })).content as { text: string }[])[0].text);
    expect(await call({})).toMatchObject({ added: 0, list: "Personal", counts: { new: 2, leftOut: 0, problems: 0 }, rows: [{ row: 3, line: "2026-11-03: EUR -8.50 Lunch", leftOut: null }, { row: 2 }] });
    expect(getDb().select().from(moneyEntries).all()).toEqual([]);
    expect(await call({ commit: true, rows: [3], list: "personal" })).toMatchObject({ added: 1 });
    expect(all()).toMatchObject([{ note: "Lunch" }]);
    expect(getDb().select().from(activityLog).all().map((row) => row.summary)).toEqual(["Previewed a bank statement (2 new)", "Added 1 entry from a bank statement to Personal"]);
  });

  it("takes what a row was for from a Category column, or from the same shop before", () => {
    money.createEntry({ kind: "expense", amount: "3", currency: "EUR", listId: 1, date: "2026-10-01", note: "Bakery", category: "eating_out" });
    const csv = "Date,Description,Amount,Currency,Category\n2026-11-01,Tesco,-23.40,EUR,groceries\n2026-11-02,Zara,-20,EUR,Shopping\n2026-11-03,Bakery,-4,EUR,\n2026-11-04,Who,-5,EUR,Miscellaneous\n2026-11-05,Wages,500,EUR,other\n2026-11-06,TESCO,-6,EUR,";
    importStatement({ csv, listId: 1 });
    const found = money.entriesBetween({ from: "2026-11-01", to: "2026-11-30" }).map((entry) => [entry.note, entry.category]);
    expect(found.reverse()).toEqual([["Tesco", "groceries"], ["Zara", "shopping"], ["Bakery", "eating_out"], ["Who", null], ["Wages", null], ["TESCO", "groceries"]]);
  });

  it("says which categories it doesn't know, and takes them once they're added", async () => {
    const token = newToken("write");
    const table = "Date,Description,Amount,Currency,Category\n2026-11-01,Vet,-40,EUR,Pets\n2026-11-02,Cat food,-9,EUR,pets \n2026-11-03,Tesco,-23.40,EUR,groceries\n2026-11-04,Wages,500,EUR,Salary";
    const send = async (more = {}) => (await rest("POST", "/money/statement", { token, body: { csv: table, ...more } })).body;
    expect((await send()).unknownCategories).toEqual(["Pets"]);
    addCategories([{ name: "Pets", help: "Food and the vet." }]);
    expect(await send({ commit: true })).toMatchObject({ added: 4, unknownCategories: [] });
    expect(all().map((entry) => entry.category)).toEqual([null, "groceries", "pets", "pets"]);
  });

  it("sorts a table Claude made into lists, and takes the import out again", async () => {
    money.createMoneyList({ name: "Trading", colour: "violet" });
    const mine = add("2026-12-01", "5");
    const token = newToken("write");
    const table = "Date,Description,Amount,Currency,List\n2026-11-01,Tesco,-23.40,EUR,\n2026-11-02,Charts,-20,USD,trading";
    const { body } = await rest("POST", "/money/statement", { token, body: { csv: table, commit: true } });
    expect(all()).toMatchObject([{ id: mine.id }, { note: "Charts", currency: "USD", listName: "Trading" }, { note: "Tesco", listName: "Personal" }]);
    const removed = await rest("POST", "/money/entries/remove", { token, body: { fromId: body.firstId, toId: body.lastId } });
    expect(removed.body).toEqual({ removed: 2 });
    expect(all().map((entry) => entry.id)).toEqual([mine.id]);
    expect((await rest("POST", "/money/entries/remove", { token, body: { fromId: body.firstId, toId: body.lastId } })).status).toBe(404);
    expect((await rest("POST", "/money/statement", { token, body: { csv: table.replace("trading", "Holidays"), commit: true } })).status).toBe(400);
    expect(all()).toHaveLength(1);
  });

  it("is closed to a read-only token", async () => {
    expect((await rest("POST", "/money/statement", { token: newToken("read"), body: { csv } })).status).toBe(403);
  });

  it("says what's wrong with a file", async () => {
    const answer = await rest("POST", "/money/statement", { token: newToken("write"), body: { csv: "%PDF-1.7" } });
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).toContain("That’s a PDF");
  });
});
