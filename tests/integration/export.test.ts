import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { EXPORTED, LEFT_OUT, exportEverything, exportJson } from "@/server/services/export";
import { addDays } from "@/lib/day";
import * as habits from "@/server/services/habits";
import { createTask, deleteTask } from "@/server/services/tasks";
import { freshDb } from "./helpers";

beforeEach(freshDb);

const saved = () => JSON.parse(exportJson(exportEverything()));

describe("the full export", () => {
  const tables = Object.entries(schema).filter(([, value]) => is(value, SQLiteTable)) as [string, SQLiteTable][];

  it("has every table, or says why not", () => {
    const missing = tables.filter(([name]) => !(name in EXPORTED) && !(name in LEFT_OUT)).map(([name]) => name);
    expect(missing, "Add these to EXPORTED or LEFT_OUT in services/export.ts").toEqual([]);
    expect(Object.keys(EXPORTED).filter((name) => name in LEFT_OUT)).toEqual([]);
    const known = new Set(tables.map(([name]) => name));
    expect([...Object.keys(EXPORTED), ...Object.keys(LEFT_OUT)].filter((name) => !known.has(name))).toEqual([]);
  });

  it("has every table of the database in the schema", () => {
    const inDatabase = getDb().all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'").map(({ name }) => name);
    const known = new Set(tables.map(([, table]) => getTableName(table)));
    // The search indexes of people and Brain, built from their tables.
    expect(inDatabase.filter((name) => !known.has(name) && !/^(people|brain)_(fts|trigrams)/.test(name))).toEqual([]);
  });

  it("puts each table under its own name", () => {
    for (const [name, table] of Object.entries(EXPORTED)) expect(table, name).toBe((schema as Record<string, unknown>)[name]);
    expect(Object.keys(saved())).toEqual(expect.arrayContaining(Object.keys(EXPORTED)));
  });

  it("has the rows as they are, without what he deleted", () => {
    const read = habits.createHabit({ name: "Read" });
    habits.pauseHabit(read.id, addDays(new Date().toISOString().slice(0, 10), 3));
    createTask({ title: "Keep this" });
    deleteTask(createTask({ title: "Gone" }).id);
    const file = saved();
    expect(file.habits).toMatchObject([{ id: read.id, name: "Read" }]);
    expect(file.habitPauses).toMatchObject([{ habitId: read.id }]);
    expect(file.tasks.map((task: { title: string }) => task.title)).toEqual(["Keep this"]);
  });

  it("writes lamports and token amounts as text", () => {
    getDb().insert(schema.solanaTokens).values({ mint: "mint", symbol: "BIG", supplyRaw: 123_456_789_012_345_678_901n }).run();
    expect(saved().solanaTokens[0].supplyRaw).toBe("123456789012345678901");
  });

  it("gives away no sign-in, token or secret link", () => {
    const db = getDb();
    const user = db.insert(schema.users).values({ username: "owner", passwordHash: "hash-of-password" }).returning().get();
    db.insert(schema.settings).values({ userId: user.id, calendarToken: "calendar-secret" }).run();
    db.insert(schema.apiTokens).values({ name: "Claude", tokenHash: "token-hash", scope: "write" }).run();
    db.insert(schema.externalCalendars).values({ name: "Work", encryptedUrl: "sealed-link", colour: "cobalt" }).run();
    db.insert(schema.classLinks).values({ encryptedUrl: "sealed-timetable" }).run();
    const text = exportJson(exportEverything());
    for (const secret of ["hash-of-password", "calendar-secret", "token-hash", "sealed-link", "sealed-timetable"]) expect(text).not.toContain(secret);
    expect(JSON.parse(text)).toMatchObject({ settings: [{ dayEndHour: 4 }], calendars: [{ name: "Work" }] });
  });
});
