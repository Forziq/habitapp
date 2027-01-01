// People (Brain, §12): who someone is, what to remember about them, their birthday and what to give them.
// Finding them is in people-index.ts. Nothing here ever says how long ago Egor spoke to anyone.
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { giftIdeas, inboxItems, people, peopleGroups, personFacts, type Person } from "@/db/schema";
import { ALIASES_MAX, BIRTHDAY_NOTICE_DAYS, DESCRIPTION_MAX, FACT_MAX, GROUP_MAX, isBirthday, NAME_MAX, nextBirthday, PERSON_NOTES_MAX, type NextBirthday } from "@/lib/people";
import { imageLinks, type ImageLinks } from "@/server/media-links";
import { invalid, notFound, parseInput } from "./errors";
import { findPeople, indexGroup, indexPerson, type FoundPerson } from "./people-index";
import { currentDay } from "./settings";
import { defined } from "./validation";

const oneLine = (max: number) => z.string().max(max * 2).transform((text) => text.replace(/\s+/g, " ").trim()).refine((text) => text.length <= max, `Keep it to ${max} characters.`);
const named = (max: number, message: string) => oneLine(max).refine((text) => text !== "", message);

export const factText = named(FACT_MAX, "Write something about them.");
export const giftText = named(FACT_MAX, "Write what to give them.");
/** No defaults here, so a partial update never resets a field that was left out. */
export const personFields = z.object({
  name: named(NAME_MAX, "Give them a name."),
  group: oneLine(GROUP_MAX).nullable().describe("The group's name or one of its other names. A new name makes a new group. null: no group."),
  description: oneLine(DESCRIPTION_MAX).describe("Who they are, in one line."),
  birthday: z.string().refine(isBirthday, "Not a valid birthday.").nullable().describe("YYYY-MM-DD, or MM-DD when the year isn't known."),
  notes: z.string().trim().max(PERSON_NOTES_MAX, `Keep it under ${PERSON_NOTES_MAX} characters.`),
});
export const personCreate = personFields.partial().required({ name: true }).extend({ facts: z.array(factText).max(50).optional().describe("One line each.") });
const personUpdate = personFields.partial();
export type PersonInput = z.input<typeof personCreate>;
export type PersonPatch = z.input<typeof personUpdate>;

const groupInput = z.object({
  name: named(GROUP_MAX, "Give the group a name."),
  aliases: z.array(oneLine(GROUP_MAX)).max(ALIASES_MAX, `${ALIASES_MAX} other names at most.`),
});
export type GroupInput = z.input<typeof groupInput>;

export type PeopleGroup = { id: number; name: string; aliases: string[]; /** How many people are in it. */ count: number };
/** One row of a list. */
export type PersonRow = Pick<Person, "id" | "name" | "description" | "birthday"> & { group: string | null };
export type PersonLine = { id: number; text: string };
export type GiftIdea = PersonLine & { givenOn: string | null };
export type PersonView = PersonRow & {
  notes: string;
  facts: PersonLine[];
  gifts: GiftIdea[];
  /** From captured notes about them. */
  photos: ({ id: number } & ImageLinks)[];
};
export type PersonResult = PersonRow & Omit<FoundPerson, "id">;
export type ComingBirthday = { id: number; name: string } & NextBirthday;

const isLive = isNull(people.deletedAt);
const same = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" }) === 0;

function rows(ids?: number[]): PersonRow[] {
  return getDb()
    .select({ id: people.id, name: people.name, description: people.description, birthday: people.birthday, group: peopleGroups.name })
    .from(people)
    .leftJoin(peopleGroups, eq(peopleGroups.id, people.groupId))
    .where(and(isLive, ids && inArray(people.id, ids)))
    .all()
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.id - b.id);
}

/** Everyone, by name. */
export const listPeople = () => rows();

function requirePerson(personId: number): Person {
  const row = getDb().select().from(people).where(and(eq(people.id, personId), isLive)).get();
  if (!row) throw notFound("Unknown person.");
  return row;
}

export function getPerson(personId: number): PersonView {
  const { notes } = requirePerson(personId);
  const db = getDb();
  return {
    ...rows([personId])[0],
    notes,
    facts: db.select({ id: personFacts.id, text: personFacts.text }).from(personFacts).where(and(eq(personFacts.personId, personId), isNull(personFacts.deletedAt))).orderBy(asc(personFacts.id)).all(),
    gifts: db
      .select({ id: giftIdeas.id, text: giftIdeas.text, givenOn: giftIdeas.givenOn })
      .from(giftIdeas)
      .where(and(eq(giftIdeas.personId, personId), isNull(giftIdeas.deletedAt)))
      // Those still to give first.
      .orderBy(sql`${giftIdeas.givenOn} IS NOT NULL`, asc(giftIdeas.id))
      .all(),
    photos: db
      .select({ id: inboxItems.id, key: inboxItems.photoKey })
      .from(inboxItems)
      .where(and(eq(inboxItems.personId, personId), isNotNull(inboxItems.photoKey)))
      .orderBy(asc(inboxItems.id))
      .all()
      .map(({ id, key }) => ({ id, ...imageLinks(key!) })),
  };
}

export function listGroups(): PeopleGroup[] {
  const counts = new Map(
    getDb().select({ id: people.groupId, n: sql<number>`count(*)` }).from(people).where(isLive).groupBy(people.groupId).all().map(({ id, n }) => [id, n]),
  );
  return getDb().select().from(peopleGroups).orderBy(asc(peopleGroups.id)).all().map(({ id, name, aliases }) => ({ id, name, aliases, count: counts.get(id) ?? 0 }));
}

/** By its name or another of its names. */
function groupNamed(name: string): PeopleGroup | undefined {
  const groups = listGroups();
  return groups.find((group) => same(group.name, name)) ?? groups.find((group) => group.aliases.some((alias) => same(alias, name)));
}

function groupIdFor(name: string | null): number | null {
  if (!name) return null;
  return groupNamed(name)?.id ?? getDb().insert(peopleGroups).values({ name }).returning().get().id;
}

/** Two people can share a name, but not in the same group. */
function requireNew(name: string, groupId: number | null, except?: number): void {
  const twins = getDb().select({ id: people.id, name: people.name, groupId: people.groupId }).from(people).where(isLive).all();
  if (twins.some((twin) => twin.id !== except && twin.groupId === groupId && same(twin.name, name))) throw invalid(`${name} is here already.`);
}

export function addPerson(input: PersonInput): PersonView {
  const { name, group = null, description = "", birthday = null, notes = "", facts = [] } = parseInput(personCreate, input);
  return getDb().transaction((tx) => {
    const groupId = groupIdFor(group);
    requireNew(name, groupId);
    const { id } = tx.insert(people).values({ name, groupId, description, birthday, notes }).returning().get();
    if (facts.length > 0) tx.insert(personFacts).values(facts.map((text) => ({ personId: id, text }))).run();
    indexPerson(id);
    return getPerson(id);
  });
}

/** Changes the given fields and leaves the others as they are. */
export function updatePerson(personId: number, patch: PersonPatch): PersonView {
  const { group, ...changes } = defined(parseInput(personUpdate, patch));
  if (group === undefined && Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  return getDb().transaction((tx) => {
    const before = requirePerson(personId);
    const groupId = group === undefined ? before.groupId : groupIdFor(group);
    requireNew(changes.name ?? before.name, groupId, personId);
    tx.update(people).set({ ...changes, groupId }).where(eq(people.id, personId)).run();
    indexPerson(personId);
    return getPerson(personId);
  });
}

/** Hidden with everything about them, so Undo brings it all back. */
export function deletePerson(personId: number): void {
  requirePerson(personId);
  getDb().transaction((tx) => {
    tx.update(people).set({ deletedAt: new Date() }).where(eq(people.id, personId)).run();
    indexPerson(personId);
  });
}

export function restorePerson(personId: number): void {
  getDb().transaction((tx) => {
    const { changes } = tx.update(people).set({ deletedAt: null }).where(eq(people.id, personId)).run();
    if (changes === 0) throw notFound("Unknown person.");
    indexPerson(personId);
  });
}

/** Facts and gift ideas are both lines about one person. */
const LINES = { fact: { table: personFacts, text: factText }, gift: { table: giftIdeas, text: giftText } } as const;
export type LineKind = keyof typeof LINES;

function requireLine(kind: LineKind, lineId: number, deleted = false): { personId: number } {
  const { table } = LINES[kind];
  const row = getDb()
    .select({ personId: table.personId })
    .from(table)
    .where(and(eq(table.id, lineId), deleted ? isNotNull(table.deletedAt) : isNull(table.deletedAt)))
    .get();
  if (!row) throw notFound(kind === "fact" ? "Unknown fact." : "Unknown gift idea.");
  return row;
}

export function addLine(kind: LineKind, personId: number, text: string): PersonLine {
  const { table, text: schema } = LINES[kind];
  const value = parseInput(schema, text);
  requirePerson(personId);
  return getDb().transaction((tx) => {
    const { id } = tx.insert(table).values({ personId, text: value }).returning({ id: table.id }).get();
    if (kind === "fact") indexPerson(personId);
    return { id, text: value };
  });
}

function changeLine(kind: LineKind, lineId: number, change: { text: string } | { deletedAt: Date | null }): void {
  const { personId } = requireLine(kind, lineId, "deletedAt" in change && change.deletedAt === null);
  const { table } = LINES[kind];
  getDb().transaction((tx) => {
    tx.update(table).set(change).where(eq(table.id, lineId)).run();
    if (kind === "fact") indexPerson(personId);
  });
}

export const updateLine = (kind: LineKind, lineId: number, text: string) => changeLine(kind, lineId, { text: parseInput(LINES[kind].text, text) });
export const deleteLine = (kind: LineKind, lineId: number) => changeLine(kind, lineId, { deletedAt: new Date() });
export const restoreLine = (kind: LineKind, lineId: number) => changeLine(kind, lineId, { deletedAt: null });

export function setGiven(giftId: number, given: boolean): void {
  requireLine("gift", giftId);
  getDb().update(giftIdeas).set({ givenOn: given ? currentDay() : null }).where(eq(giftIdeas.id, giftId)).run();
}

/** A captured note about someone: one short line becomes a fact, anything longer goes under their notes. */
export function addNoteTo(personId: number, note: string): void {
  const text = note.trim();
  if (!text.includes("\n") && text.length <= FACT_MAX) return void addLine("fact", personId, text);
  const { notes } = requirePerson(personId);
  updatePerson(personId, { notes: notes ? `${notes}\n\n${text}` : text });
}

function requireFreeNames({ name, aliases }: { name: string; aliases: string[] }, except?: number): void {
  for (const one of [name, ...aliases]) {
    const taken = groupNamed(one);
    if (taken && taken.id !== except) throw invalid(`“${one}” is ${same(taken.name, one) ? "a group already" : `another name for ${taken.name}`}.`);
  }
}

function groupValues(input: GroupInput): { name: string; aliases: string[] } {
  const { name, aliases } = parseInput(groupInput, input);
  return { name, aliases: aliases.filter((alias, index) => alias !== "" && !same(alias, name) && aliases.findIndex((other) => same(other, alias)) === index) };
}

export function addGroup(input: GroupInput): number {
  const values = groupValues(input);
  requireFreeNames(values);
  return getDb().insert(peopleGroups).values(values).returning().get().id;
}

export function updateGroup(groupId: number, input: GroupInput): void {
  const values = groupValues(input);
  requireFreeNames(values, groupId);
  getDb().transaction((tx) => {
    const { changes } = tx.update(peopleGroups).set(values).where(eq(peopleGroups.id, groupId)).run();
    if (changes === 0) throw notFound("Unknown group.");
    indexGroup(groupId);
  });
}

/** Only an empty one, so nobody loses their group by accident. */
export function deleteGroup(groupId: number): void {
  const group = listGroups().find((one) => one.id === groupId);
  if (!group) throw notFound("Unknown group.");
  if (group.count > 0) throw invalid(`${group.name} still has people in it.`);
  getDb().delete(peopleGroups).where(eq(peopleGroups.id, groupId)).run();
}

export const searchQueries = z.array(z.string().trim().min(1).max(200)).min(1).max(10);

/** The people who fit any of the queries, best first. */
export function searchPeople(queries: string[], limit?: number): PersonResult[] {
  const found = findPeople(parseInput(searchQueries, queries), limit);
  const byId = new Map(rows(found.map(({ id }) => id)).map((row) => [row.id, row]));
  return found.map(({ id, score, matches }) => ({ ...byId.get(id)!, score, matches }));
}

/** Everyone in one line each: "Aoife · College · works at the print shop · trades gold; climbs". */
export function peopleDirectory(): { id: number; line: string }[] {
  const facts = new Map<number, string[]>();
  for (const { personId, text } of getDb().select({ personId: personFacts.personId, text: personFacts.text }).from(personFacts).where(isNull(personFacts.deletedAt)).orderBy(asc(personFacts.id)).all()) {
    facts.set(personId, [...(facts.get(personId) ?? []), text]);
  }
  return listPeople().map(({ id, name, group, description }) => ({ id, line: [name, group, description, facts.get(id)?.join("; ")].filter(Boolean).join(" · ") }));
}

/** Everyone whose birthday is known. */
export function birthdayPeople(): { id: number; name: string; birthday: string; createdAt: Date }[] {
  return getDb()
    .select({ id: people.id, name: people.name, birthday: people.birthday, createdAt: people.createdAt })
    .from(people)
    .where(and(isNull(people.deletedAt), isNotNull(people.birthday)))
    .orderBy(asc(people.id))
    .all()
    .map(({ birthday, ...person }) => ({ ...person, birthday: birthday! }));
}

/** The birthdays coming up with the gift ideas that haven't been given, for the notification. */
export function birthdaysToPrepare(today: string, days: number): (ComingBirthday & { gifts: string[] })[] {
  const coming = comingBirthdays(today, days);
  if (coming.length === 0) return [];
  const ideas = getDb().select({ personId: giftIdeas.personId, text: giftIdeas.text }).from(giftIdeas).where(and(isNull(giftIdeas.deletedAt), isNull(giftIdeas.givenOn))).orderBy(asc(giftIdeas.id)).all();
  return coming.map((one) => ({ ...one, gifts: ideas.filter((idea) => idea.personId === one.id).map((idea) => idea.text) }));
}

/** Birthdays from today to that many days ahead, the nearest first. */
export function comingBirthdays(today: string, days = BIRTHDAY_NOTICE_DAYS): ComingBirthday[] {
  return listPeople()
    .flatMap(({ id, name, birthday }) => (birthday ? [{ id, name, ...nextBirthday(birthday, today) }] : []))
    .filter(({ daysLeft }) => daysLeft <= days)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
