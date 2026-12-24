// How a search reads what was typed: which words count, what a misspelt one could be, and which to set in bold.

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
