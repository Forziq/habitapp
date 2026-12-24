// People (Brain): birthdays, initials, and how a search reads what was typed.
import { daysBetween, isValidDate } from "./day";

export const NAME_MAX = 80;
export const GROUP_MAX = 40;
export const DESCRIPTION_MAX = 160;
export const FACT_MAX = 200;
export const PERSON_NOTES_MAX = 5000;
export const ALIASES_MAX = 10;

/** Today says a birthday is coming this many days before. */
export const BIRTHDAY_NOTICE_DAYS = 3;
/** The People page looks further ahead. */
export const COMING_UP_DAYS = 30;

export const personHref = (personId: number) => `/brain/people/${personId}`;

/** Any leap year, so 29 February is a day of the year too. */
const LEAP_YEAR = "2000";

/** "2005-03-14", or "03-14" when the year isn't known. */
export function isBirthday(text: string): boolean {
  return isValidDate(text.length === 5 ? `${LEAP_YEAR}-${text}` : text);
}

/** "03-14" → a date that can be written out as a day and a month. */
export const birthdayDate = (birthday: string) => `${LEAP_YEAR}-${birthday.slice(-5)}`;

export type NextBirthday = {
  date: string;
  /** 0: today. */
  daysLeft: number;
  /** null when the year isn't known. */
  turns: number | null;
};

/** The next time it comes round, today included. 29 February is on the 28th in years without one. */
export function nextBirthday(birthday: string, today: string): NextBirthday {
  const monthDay = birthday.slice(-5);
  const inYear = (year: number) => {
    const date = `${year}-${monthDay}`;
    return isValidDate(date) ? date : `${year}-02-28`;
  };
  const thisYear = Number(today.slice(0, 4));
  const date = inYear(thisYear) >= today ? inYear(thisYear) : inYear(thisYear + 1);
  const born = birthday.length === 10 ? Number(birthday.slice(0, 4)) : null;
  return { date, daysLeft: daysBetween(today, date), turns: born === null ? null : Number(date.slice(0, 4)) - born };
}

/** "today", "tomorrow", "in 12 days". */
export function inDays(days: number): string {
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

/** "AO" for Aoife O'Brien, "S" for Sam. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu) ?? [];
  const first = words.at(0)?.[0] ?? "?";
  return `${first}${words.length > 1 ? words.at(-1)![0] : ""}`.toUpperCase();
}

/** Lower case and without accents, the way the search index compares words. */
export function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function wordsOf(text: string): string[] {
  return text.match(/[\p{L}\p{N}]+/gu) ?? [];
}

const SMALL_WORDS = new Set("a an and are at by does for from has have he her him his i in is it me my of on or she s that the their them they to was were what which who whos whose with".split(" "));

/** The words of a question that say something, once each. If they are all small ones, they are what's left. */
export function searchWords(query: string): string[] {
  const words = [...new Set(wordsOf(query).map(plain))];
  const telling = words.filter((word) => !SMALL_WORDS.has(word));
  return telling.length > 0 ? telling : words;
}

/** Someone who does a thing, back to the thing: "trader" → "trad", "climbers" → "climb", "runner" → "run". */
export function doerStem(word: string): string | null {
  const rest = word.match(/^(.+)[eo]rs?$/)?.[1];
  if (!rest) return null;
  const single = rest.replace(/([bdglmnprt])\1$/, "$1");
  return single.length >= (single === rest ? 4 : 3) ? single : null;
}

/** How many letters may be wrong: none in a short word, two in a long one. */
export function typosAllowed(word: string): number {
  return word.length < 4 ? 0 : word.length < 8 ? 1 : 2;
}

/** The fewest letters to change, add, drop or swap with a neighbour to get from one word to the other. */
export function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const changed = rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, changed);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/** The runs of three letters in a word and in the word with two neighbours swapped, which is how most typos start. */
export function typoTrigrams(word: string): string[] {
  const spellings = [word, ...Array.from({ length: word.length - 1 }, (_, i) => word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2))];
  return [...new Set(spellings.flatMap((spelling) => Array.from({ length: Math.max(0, spelling.length - 2) }, (_, i) => spelling.slice(i, i + 3))))];
}

/** Cuts a text where the given words are, to set them in bold. */
export function markWords(text: string, words: string[]): { text: string; found: boolean }[] {
  const wanted = new Set(words.map(plain));
  return text.split(/([\p{L}\p{N}]+)/u).filter(Boolean).reduce<{ text: string; found: boolean }[]>((parts, piece) => {
    const found = wanted.has(plain(piece));
    const last = parts.at(-1);
    if (last && last.found === found) last.text += piece;
    else parts.push({ text: piece, found });
    return parts;
  }, []);
}
