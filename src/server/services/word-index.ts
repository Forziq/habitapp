// Finding a record by anything written about it, for People and Brain. Each has two FTS5 tables: one holds the words
// by field, stemmed, so "trading" finds "trades"; the other holds the same words cut in threes, so a misspelt one
// still finds its way. The services that own the records write both after every change.
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { doerStem, editDistance, plain, searchWords, typosAllowed, typoTrigrams, wordsOf } from "@/lib/words";

const EXACT = 1;
const START_OF_WORD = 0.85;
const DOER = 0.8;
const MISSPELT = 0.65;
/** How much of what is still missing to 100 the other queries can add. */
const AGREEMENT = 0.3;
/** A word nothing has takes less from the score than one that points at something gives. */
const UNKNOWN_WORD = 0.5;
const MISSPELT_CANDIDATES = 50;
const RESULTS = 5;

const OPEN = "\u0001";
const CLOSE = "\u0002";

/** A line of a record that matched, with the words in it that did. */
export type Match<F extends string> = { field: F; text: string; words: string[] };
export type Found<F extends string> = { id: number; /** 0 to 100. */ score: number; matches: Match<F>[] };

type Index<F extends string> = {
  /** The FTS5 table by field, and the one of trigrams, whose only column is "words". */
  words: string;
  trigrams: string;
  /** The first table's columns in their order: what a match there is called, and how much it says about what is meant. */
  fields: readonly (readonly [field: F, weight: number, column: string])[];
  /** Short texts to go through whole: a wrong letter in a short name leaves no three in a row. */
  names?: () => string[];
};

export function wordIndex<F extends string>({ words: wordTable, trigrams, fields, names }: Index<F>) {
  type Hit = { quality: number; matches: Match<F>[] };
  type Hits = Map<number, Hit>;

  const table = sql.identifier(wordTable);
  const trigramTable = sql.identifier(trigrams);
  const columnNames = sql.join(fields.map(([, , column]) => sql.identifier(column)), sql`, `);
  const weightOf = (field: F) => fields.find(([name]) => name === field)![1];
  const bestField = (matches: Match<F>[]) => Math.max(...matches.map(({ field }) => weightOf(field)));

  /** The records with this word somewhere. asked: in the words of FTS5. start: what the words found must begin with. */
  function lookUp(asked: string, quality: number, start = ""): Hits {
    const marked = sql.join(fields.map((_, column) => sql`highlight(${table}, ${sql.raw(String(column))}, ${OPEN}, ${CLOSE}) AS ${sql.identifier(`f${column}`)}`), sql`, `);
    const rows = getDb().all<{ id: number } & Record<string, string>>(sql`SELECT rowid AS id, ${marked} FROM ${table} WHERE ${table} MATCH ${asked}`);
    return new Map(
      rows.flatMap((row) => {
        const matches = fields.flatMap(([field], column) =>
          row[`f${column}`]
            .split("\n")
            .filter((line) => line.includes(OPEN))
            .map((line) => ({ field, text: line.replaceAll(OPEN, "").replaceAll(CLOSE, ""), words: line.split(OPEN).slice(1).map((part) => part.split(CLOSE)[0]).filter((word) => plain(word).startsWith(start)) }))
            .filter(({ words }) => words.length > 0),
        );
        return matches.length > 0 ? [[row.id, { quality: quality * bestField(matches), matches }] as const] : [];
      }),
    );
  }

  /** The word in a record's own spelling that is closest to a misspelt one, if any is close enough. */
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
    const close = getDb().all<{ text: string }>(sql`SELECT words AS text FROM ${trigramTable} WHERE ${trigramTable} MATCH ${asked} ORDER BY rank LIMIT ${MISSPELT_CANDIDATES}`);
    const texts = [...close.map(({ text }) => text), ...(names?.() ?? [])];
    const meant = new Set(texts.map((text) => closestWord(text, word)).filter((one) => one !== null).map(plain));
    return best([...meant].map((one) => lookUp(`"${one}"`, MISSPELT)));
  }

  /** Several lookups as one: for each record the best of them. */
  function best(lookups: Hits[]): Hits {
    const all: Hits = new Map();
    for (const hits of lookups) for (const [id, hit] of hits) if (hit.quality > (all.get(id)?.quality ?? 0)) all.set(id, hit);
    return all;
  }

  function lookUpWord(word: string): Hits {
    const stem = doerStem(word);
    // The index cuts the endings off here too, so "mes" would find everything that starts with "me".
    const found = best([
      lookUp(`"${word}"`, EXACT),
      ...(word.length > 1 ? [lookUp(`"${word}"*`, START_OF_WORD, word)] : []),
      ...(stem ? [lookUp(`"${stem}"*`, DOER)] : []),
    ]);
    return found.size > 0 ? found : lookUpMisspelt(word);
  }

  /** How well each record fits one query, 0 to 1. A word that fits few counts for more than one that fits half of them. */
  function answer(query: string): Hits {
    const words = searchWords(query).map((word) => {
      const hits = lookUpWord(word);
      return { hits, weight: hits.size === 0 ? UNKNOWN_WORD : 1 / (1 + Math.log(hits.size)) };
    });
    const whole = words.reduce((sum, { weight }) => sum + weight, 0);
    const fitting: Hits = new Map();
    for (const { hits, weight } of words) {
      for (const [id, { quality, matches }] of hits) {
        const before = fitting.get(id) ?? { quality: 0, matches: [] };
        fitting.set(id, { quality: before.quality + (quality * weight) / whole, matches: [...before.matches, ...matches] });
      }
    }
    return fitting;
  }

  /** The same line found for two words is one line with both. */
  function joinMatches(matches: Match<F>[]): Match<F>[] {
    const lines = new Map<string, Match<F>>();
    for (const { field, text, words } of matches) {
      const key = `${field}\n${text}`;
      lines.set(key, { field, text, words: [...new Set([...(lines.get(key)?.words ?? []), ...words])] });
    }
    return [...lines.values()].sort((a, b) => weightOf(b.field) - weightOf(a.field));
  }

  return {
    /** Writes a record's words, one string a field, in place of what was there. null: takes it out. */
    write(id: number, texts: string[] | null): void {
      const db = getDb();
      db.run(sql`DELETE FROM ${table} WHERE rowid = ${id}`);
      db.run(sql`DELETE FROM ${trigramTable} WHERE rowid = ${id}`);
      if (!texts) return;
      const values = sql.join(texts.map((text) => sql`${text}`), sql`, `);
      db.run(sql`INSERT INTO ${table} (rowid, ${columnNames}) VALUES (${id}, ${values})`);
      db.run(sql`INSERT INTO ${trigramTable} (rowid, words) VALUES (${id}, ${texts.join("\n")})`);
    },

    /** Every record that fits, best first: how well it fits its best query, and a little more for each other one it fits. */
    find(queries: string[], limit = RESULTS): Found<F>[] {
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
    },
  };
}
