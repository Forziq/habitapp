// Finding a person (§12). people_fts holds each person's words by field, stemmed, so "trading" finds "trades";
// people_trigrams holds the same words cut in threes, so a misspelt one still finds its way.
// Both are written here, after every change to a person, their facts or their group.
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { people, peopleGroups, personFacts } from "@/db/schema";
import { doerStem, editDistance, plain, searchWords, typosAllowed, typoTrigrams, wordsOf } from "@/lib/people";

/** In the order of the index's columns, with how much a match there says about who is meant. */
const FIELDS = [
  ["name", 1],
  ["group", 0.7],
  ["description", 0.9],
  ["fact", 0.9],
  ["note", 0.6],
] as const;
export type PersonField = (typeof FIELDS)[number][0];

const EXACT = 1;
const START_OF_WORD = 0.85;
const DOER = 0.8;
const MISSPELT = 0.65;
/** How much of what is still missing to 100 the other queries can add. */
const AGREEMENT = 0.3;
/** A word nobody has takes less from the score than one that points at someone gives. */
const UNKNOWN_WORD = 0.5;
const MISSPELT_CANDIDATES = 50;
const RESULTS = 5;

const OPEN = "\u0001";
const CLOSE = "\u0002";

export function indexPerson(personId: number): void {
  const db = getDb();
  db.run(sql`DELETE FROM people_fts WHERE rowid = ${personId}`);
  db.run(sql`DELETE FROM people_trigrams WHERE rowid = ${personId}`);
  const person = db
    .select({ name: people.name, description: people.description, notes: people.notes, group: peopleGroups.name, aliases: peopleGroups.aliases })
    .from(people)
    .leftJoin(peopleGroups, eq(peopleGroups.id, people.groupId))
    .where(and(eq(people.id, personId), isNull(people.deletedAt)))
    .get();
  if (!person) return;
  const facts = db
    .select({ text: personFacts.text })
    .from(personFacts)
    .where(and(eq(personFacts.personId, personId), isNull(personFacts.deletedAt)))
    .orderBy(asc(personFacts.id))
    .all()
    .map(({ text }) => text)
    .join("\n");
  const groups = [person.group, ...(person.aliases ?? [])].filter(Boolean).join("\n");
  const { name, description, notes } = person;
  db.run(sql`INSERT INTO people_fts (rowid, name, groups, description, facts, notes) VALUES (${personId}, ${name}, ${groups}, ${description}, ${facts}, ${notes})`);
  db.run(sql`INSERT INTO people_trigrams (rowid, words) VALUES (${personId}, ${[name, groups, description, facts, notes].join("\n")})`);
}

export function indexGroup(groupId: number): void {
  getDb().select({ id: people.id }).from(people).where(eq(people.groupId, groupId)).all().forEach(({ id }) => indexPerson(id));
}

/** A line of a person that matched, with the words in it that did. */
export type PersonMatch = { field: PersonField; text: string; words: string[] };
type Hit = { quality: number; matches: PersonMatch[] };
type Hits = Map<number, Hit>;
type Row = { id: number } & Record<`f${0 | 1 | 2 | 3 | 4}`, string>;

/** The people with this word somewhere. asked: in the words of FTS5. */
function lookUp(asked: string, quality: number): Hits {
  const rows = getDb().all<Row>(sql`
    SELECT rowid AS id,
      highlight(people_fts, 0, ${OPEN}, ${CLOSE}) AS f0, highlight(people_fts, 1, ${OPEN}, ${CLOSE}) AS f1, highlight(people_fts, 2, ${OPEN}, ${CLOSE}) AS f2,
      highlight(people_fts, 3, ${OPEN}, ${CLOSE}) AS f3, highlight(people_fts, 4, ${OPEN}, ${CLOSE}) AS f4
    FROM people_fts WHERE people_fts MATCH ${asked}`);
  return new Map(
    rows.map((row) => {
      const fields = [row.f0, row.f1, row.f2, row.f3, row.f4];
      const matches = fields.flatMap((text, index) =>
        text
          .split("\n")
          .filter((line) => line.includes(OPEN))
          .map((line) => ({ field: FIELDS[index][0], text: line.replaceAll(OPEN, "").replaceAll(CLOSE, ""), words: line.split(OPEN).slice(1).map((part) => part.split(CLOSE)[0]) })),
      );
      return [row.id, { quality: quality * bestField(matches), matches }];
    }),
  );
}

const weightOf = (field: PersonField) => FIELDS.find(([name]) => name === field)![1];
const bestField = (matches: PersonMatch[]) => Math.max(...matches.map(({ field }) => weightOf(field)));

/** The word in a person's own spelling that is closest to a misspelt one, if any is close enough. */
function closestWord(text: string, word: string): string | null {
  const [best] = wordsOf(text)
    .map((candidate) => ({ candidate, distance: editDistance(plain(candidate), word) }))
    .filter(({ distance }) => distance <= typosAllowed(word))
    .sort((a, b) => a.distance - b.distance);
  return best?.candidate ?? null;
}

function lookUpMisspelt(word: string): Hits {
  if (typosAllowed(word) === 0) return new Map();
  const asked = typoTrigrams(word).map((part) => `"${part}"`).join(" OR ");
  const db = getDb();
  const texts = [
    ...db.all<{ text: string }>(sql`SELECT words AS text FROM people_trigrams WHERE people_trigrams MATCH ${asked} ORDER BY rank LIMIT ${MISSPELT_CANDIDATES}`),
    // A wrong letter in a short name leaves no three in a row, so every name is looked at.
    ...db.select({ text: people.name }).from(people).where(isNull(people.deletedAt)).all(),
  ];
  const meant = new Set(texts.map(({ text }) => closestWord(text, word)).filter((one) => one !== null).map(plain));
  return best([...meant].map((one) => lookUp(`"${one}"`, MISSPELT)));
}

/** Several lookups as one: for each person the best of them. */
function best(lookups: Hits[]): Hits {
  const all: Hits = new Map();
  for (const hits of lookups) for (const [id, hit] of hits) if (hit.quality > (all.get(id)?.quality ?? 0)) all.set(id, hit);
  return all;
}

function lookUpWord(word: string): Hits {
  const stem = doerStem(word);
  const found = best([
    lookUp(`"${word}"`, EXACT),
    ...(word.length > 1 ? [lookUp(`"${word}"*`, START_OF_WORD)] : []),
    ...(stem ? [lookUp(`"${stem}"*`, DOER)] : []),
  ]);
  return found.size > 0 ? found : lookUpMisspelt(word);
}

/** How well each person fits one query, 0 to 1. A word that fits few people counts for more than one that fits half of them. */
function answer(query: string): Hits {
  const words = searchWords(query).map((word) => {
    const hits = lookUpWord(word);
    return { hits, weight: hits.size === 0 ? UNKNOWN_WORD : 1 / (1 + Math.log(hits.size)) };
  });
  const whole = words.reduce((sum, { weight }) => sum + weight, 0);
  const people: Hits = new Map();
  for (const { hits, weight } of words) {
    for (const [id, { quality, matches }] of hits) {
      const before = people.get(id) ?? { quality: 0, matches: [] };
      people.set(id, { quality: before.quality + (quality * weight) / whole, matches: [...before.matches, ...matches] });
    }
  }
  return people;
}

/** The same line found for two words is one line with both. */
function joinMatches(matches: PersonMatch[]): PersonMatch[] {
  const lines = new Map<string, PersonMatch>();
  for (const { field, text, words } of matches) {
    const key = `${field}\n${text}`;
    lines.set(key, { field, text, words: [...new Set([...(lines.get(key)?.words ?? []), ...words])] });
  }
  return [...lines.values()].sort((a, b) => weightOf(b.field) - weightOf(a.field));
}

export type FoundPerson = { id: number; /** 0 to 100. */ score: number; matches: PersonMatch[] };

/** Everyone who fits, best first: how well they fit their best query, and a little more for each other one they fit. */
export function findPeople(queries: string[], limit = RESULTS): FoundPerson[] {
  const answers = queries.map(answer);
  const ids = new Set(answers.flatMap((hits) => [...hits.keys()]));
  return [...ids]
    .map((id) => {
      const hits = answers.map((one) => one.get(id)).filter((hit) => hit !== undefined);
      const top = Math.max(...hits.map(({ quality }) => quality));
      const others = answers.length > 1 ? (hits.reduce((sum, { quality }) => sum + quality, 0) - top) / (answers.length - 1) : 0;
      return { id, score: Math.round(100 * (top + (1 - top) * AGREEMENT * others)), matches: joinMatches(hits.flatMap(({ matches }) => matches)) };
    })
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, limit);
}
