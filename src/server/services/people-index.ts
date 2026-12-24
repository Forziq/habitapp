// The words People is searched by (§12): written here after every change to a person, their facts or their group.
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db/client";
import { people, peopleGroups, personFacts } from "@/db/schema";
import { wordIndex, type Found } from "./word-index";

const index = wordIndex({
  words: "people_fts",
  trigrams: "people_trigrams",
  fields: [
    ["name", 1, "name"],
    ["group", 0.7, "groups"],
    ["description", 0.9, "description"],
    ["fact", 0.9, "facts"],
    ["note", 0.6, "notes"],
  ],
  names: () => getDb().select({ name: people.name }).from(people).where(isNull(people.deletedAt)).all().map(({ name }) => name),
});

export type FoundPerson = Found<"name" | "group" | "description" | "fact" | "note">;

/** Everyone who fits any of the queries, best first. */
export const findPeople = (queries: string[], limit?: number): FoundPerson[] => index.find(queries, limit);

export function indexPerson(personId: number): void {
  const db = getDb();
  const person = db
    .select({ name: people.name, description: people.description, notes: people.notes, group: peopleGroups.name, aliases: peopleGroups.aliases })
    .from(people)
    .leftJoin(peopleGroups, eq(peopleGroups.id, people.groupId))
    .where(and(eq(people.id, personId), isNull(people.deletedAt)))
    .get();
  if (!person) return index.write(personId, null);
  const facts = db
    .select({ text: personFacts.text })
    .from(personFacts)
    .where(and(eq(personFacts.personId, personId), isNull(personFacts.deletedAt)))
    .orderBy(asc(personFacts.id))
    .all()
    .map(({ text }) => text)
    .join("\n");
  const groups = [person.group, ...(person.aliases ?? [])].filter(Boolean).join("\n");
  index.write(personId, [person.name, groups, person.description, facts, person.notes]);
}

export function indexGroup(groupId: number): void {
  getDb().select({ id: people.id }).from(people).where(eq(people.groupId, groupId)).all().forEach(({ id }) => indexPerson(id));
}
