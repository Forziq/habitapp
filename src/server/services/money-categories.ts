// What expenses are for (§9). The usual categories come with the app; Claude adds more when it sorts
// expenses and none of them fits, or when it splits a crowded one up.
import { and, asc, eq, isNotNull, isNull, lt, max, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { moneyCategories, moneyEntries } from "@/db/schema";
import { CATEGORY_ICONS, SUBSCRIPTIONS_CATEGORY, type CategoryItem } from "@/lib/money";
import { invalid, notFound, parseInput } from "./errors";
import { defined } from "./validation";

/** "Other" and nothing else sorts from here on: new ones go before it. */
const LAST = 1000;
/** Asks for expenses without a category, so none can be called that. */
export const NO_CATEGORY_FILTER = "none";
const MAX_NEW = 20;

const itemColumns = { key: moneyCategories.key, name: moneyCategories.name, help: moneyCategories.help, icon: moneyCategories.icon, tone: moneyCategories.tone };

/** The ones in use, in their order. */
export function categoryItems(): CategoryItem[] {
  return getDb().select(itemColumns).from(moneyCategories).where(isNull(moneyCategories.archivedAt)).orderBy(asc(moneyCategories.sortOrder), asc(moneyCategories.key)).all();
}

const small = (text: string) => text.trim().toLowerCase();

/** By its key or its name: "eating_out" or "Eating out". Pass the items when looking up many. */
export function categoryNamed(text: string, items = categoryItems()): CategoryItem | undefined {
  const wanted = small(text);
  return items.find((one) => one.key === wanted) ?? items.find((one) => small(one.name) === wanted);
}

export function requireCategory(text: string, items = categoryItems()): CategoryItem {
  const found = categoryNamed(text, items);
  if (!found) throw invalid(`Unknown category “${text.trim()}”. Categories: ${items.map((one) => one.key).join(", ")}. add_money_categories adds one.`);
  return found;
}

/** "Web & tools": web_tools. Letters of any alphabet stay, accents go. */
const keyOf = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");

const name = z.string().trim().min(1, "Give the category a name.").max(30, "Keep the name under 30 characters.");
const help = z.string().trim().min(1, "Say what goes in it.").max(200);
const icon = z.enum(CATEGORY_ICONS);

export const newCategories = z
  .array(
    z.strictObject({
      name: name.describe("Short, in sentence case, like “Eating out”."),
      help: help.describe("What goes in it, in one line, so the next statement is sorted the same way."),
      icon: icon.default("tag"),
    }),
  )
  .min(1)
  .max(MAX_NEW);

export const categoryPatch = z.strictObject({ name: name.optional(), help: help.optional(), icon: icon.optional(), archived: z.boolean().optional().describe("true takes it out of the pickers. Move its expenses to another one first.") });

/** The one a name would be mixed up with, archived ones included. */
function clash(wanted: string, except?: string) {
  const key = keyOf(wanted);
  if (!key || key === NO_CATEGORY_FILTER) throw invalid(`“${wanted}” can’t be a category’s name.`);
  const all = getDb().select().from(moneyCategories).all();
  return { key, taken: all.find((one) => one.key !== except && (one.key === key || keyOf(one.name) === key)) };
}

const existsAlready = (wanted: string, taken: { key: string; name: string }) => invalid(`“${wanted}” is too close to ${taken.name} (${taken.key}), which is there already.`);

/** All of them or none. One that was archived comes back as it's described now. */
export function addCategories(input: z.input<typeof newCategories>): CategoryItem[] {
  const wanted = parseInput(newCategories, input);
  return getDb().transaction((tx) => {
    const keys = wanted.map((one) => {
      const { key, taken } = clash(one.name);
      if (taken && !taken.archivedAt) throw existsAlready(one.name, taken);
      if (taken) {
        tx.update(moneyCategories).set({ ...one, archivedAt: null }).where(eq(moneyCategories.key, taken.key)).run();
        return taken.key;
      }
      const last = tx.select({ value: max(moneyCategories.sortOrder) }).from(moneyCategories).where(lt(moneyCategories.sortOrder, LAST)).get()?.value ?? 0;
      tx.insert(moneyCategories).values({ ...one, key, sortOrder: last + 1 }).run();
      return key;
    });
    return categoryItems().filter((one) => keys.includes(one.key));
  });
}

/** Changes how one is called or described, or archives it once it's empty. Its key stays. */
export function updateCategory(key: string, input: z.input<typeof categoryPatch>): CategoryItem {
  const { archived, ...values } = parseInput(categoryPatch, input);
  return getDb().transaction((tx) => {
    const before = tx.select().from(moneyCategories).where(eq(moneyCategories.key, key)).get();
    if (!before) throw notFound(`Unknown category “${key}”.`);
    if (values.name !== undefined) {
      const { taken } = clash(values.name, key);
      if (taken) throw existsAlready(values.name, taken);
    }
    if (archived) {
      if (key === SUBSCRIPTIONS_CATEGORY) throw invalid(`${before.name} is where subscriptions go when they renew, so it stays.`);
      const used = tx.select({ count: sql<number>`count(*)` }).from(moneyEntries).where(and(eq(moneyEntries.category, key), isNull(moneyEntries.deletedAt))).get()!.count;
      if (used > 0) throw invalid(`${before.name} still has ${used === 1 ? "1 expense" : `${used} expenses`}. Move ${used === 1 ? "it" : "them"} to another category first.`);
      // A deleted expense that's brought back is asked about again.
      tx.update(moneyEntries).set({ category: null }).where(and(eq(moneyEntries.category, key), isNotNull(moneyEntries.deletedAt))).run();
    }
    const archivedAt = archived === undefined ? undefined : archived ? (before.archivedAt ?? new Date()) : null;
    const changes = defined({ ...values, archivedAt });
    if (Object.keys(changes).length > 0) tx.update(moneyCategories).set(changes).where(eq(moneyCategories.key, key)).run();
    return tx.select(itemColumns).from(moneyCategories).where(eq(moneyCategories.key, key)).get()!;
  });
}
