import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { settings, users } from "@/db/schema";
import { addBrainItem, getBrainItem, listBrain, updateBrainItem } from "@/server/services/brain";
import { createIdeaCategory, deleteIdeaCategory, listIdeaCategories, reorderIdeaCategories, restoreIdeaCategory, updateIdeaCategory } from "@/server/services/idea-categories";
import { freshDb, newToken, rest } from "./helpers";

beforeEach(() => {
  freshDb();
  const { id } = getDb().insert(users).values({ username: "owner", passwordHash: "x" }).returning().get();
  getDb().insert(settings).values({ userId: id }).run();
});

const category = (name: string) => createIdeaCategory({ name, tone: "violet" }).id;
const names = () => listIdeaCategories().map(({ name }) => name);

describe("categories of ideas", () => {
  it("have one name each, and his order", () => {
    const [apps, trips] = [category("Apps"), category(" Trips ")];
    expect(() => category("apps")).toThrow("Apps exists already.");
    expect(() => updateIdeaCategory(trips, { name: "APPS" })).toThrow("exists already");
    updateIdeaCategory(apps, { name: "Small apps" });
    reorderIdeaCategories([trips, apps]);
    expect(names()).toEqual(["Trips", "Small apps"]);
  });

  it("hold ideas only, and let go of one that becomes something else", () => {
    const apps = category("Apps");
    const idea = addBrainItem({ kind: "idea", text: "A bus app", categoryId: apps });
    expect(idea.category).toMatchObject({ id: apps, name: "Apps" });
    expect(() => addBrainItem({ kind: "lesson", text: "Wait", categoryId: apps })).toThrow("Only an idea");
    expect(() => updateBrainItem(idea.id, { categoryId: 99 })).toThrow("Unknown category");
    // Changing the words leaves it where it is.
    expect(updateBrainItem(idea.id, { text: "A better bus app" }).category?.id).toBe(apps);
    updateBrainItem(idea.id, { kind: "memory" });
    expect(updateBrainItem(idea.id, { kind: "idea" }).category).toBeNull();
  });

  it("can be deleted and brought back with their ideas", () => {
    const apps = category("Apps");
    const { id } = addBrainItem({ kind: "idea", text: "A bus app", categoryId: apps });
    deleteIdeaCategory(apps);
    expect([listBrain("idea").length, getBrainItem(id).category, names()]).toEqual([1, null, []]);
    restoreIdeaCategory(apps);
    expect(getBrainItem(id).category?.name).toBe("Apps");
    deleteIdeaCategory(apps);
    category("Apps");
    expect(() => restoreIdeaCategory(apps)).toThrow("exists already");
  });

  it("are read and picked by name through the API, never made there", async () => {
    const token = newToken("write");
    category("Apps");
    const { item } = (await rest("POST", "/brain", { token, body: { kind: "idea", text: "A bus app", category: "apps" } })).body;
    expect(item.category).toBe("Apps");
    addBrainItem({ kind: "idea", text: "Loose" });
    expect((await rest("GET", "/brain/categories", { token })).body).toEqual({ categories: [{ name: "Apps", ideas: 1 }], without: 1 });
    const wrong = await rest("PUT", `/brain/${item.id}/category`, { token, body: { category: "Trips" } });
    expect([wrong.status, wrong.body.error.message]).toEqual([400, "Unknown category “Trips”. There are: Apps."]);
    expect((await rest("PUT", `/brain/${item.id}/category`, { token, body: { category: null } })).body.item.category).toBeNull();
    expect((await rest("GET", `/brain/${item.id}`, { token })).body.item.category).toBeNull();
  });
});
