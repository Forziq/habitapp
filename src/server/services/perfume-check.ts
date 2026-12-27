// "Check a perfume": how well one he doesn't have fits his taste. Its notes are looked up, and nothing is saved.
import { z } from "zod";
import { matchTaste, type Judged, type Match } from "@/lib/perfume-match";
import { inPlainWords, type InWords } from "@/lib/perfume-words";
import type { NotesByPhase } from "@/lib/perfumes";
import { RATED_FOR_TASTE } from "@/lib/perfume-taste";
import { perfumeDetails } from "@/server/perfume-lookup";
import { parseInput } from "./errors";
import { foundPerfume } from "./perfume-add";
import { listPerfumes, type FoundPerfume, type PerfumeView } from "./perfumes";

const reason = z.object({ name: z.string(), family: z.string().nullable(), average: z.number().nullable().describe("The mean of his stars for perfumes with it."), said: z.union([z.literal(1), z.literal(0), z.literal(-1)]).describe("1: he likes it. -1: not for him.") });
export const perfumeCheck = z.object({
  notes: z.object({ top: z.array(z.string()), heart: z.array(z.string()), base: z.array(z.string()) }).nullable().describe("Null when neither database has them."),
  match: z
    .object({
      percent: z.number().int(), verdict: z.enum(["strong", "likely", "open", "unlikely"]), unsure: z.boolean(), known: z.number().int(), total: z.number().int(),
      pros: z.array(reason), cons: z.array(reason),
      closest: z.array(z.object({ id: z.number().int(), title: z.string(), rating: z.number(), shared: z.number().int() })),
    })
    .nullable(),
  inWords: z.string().nullable(),
  onShelf: z.number().int().nullable().describe("The id of the same perfume when it is on his shelves already."),
});

export type Checked = { notes: NotesByPhase | null; words: InWords | null; match: Match | null; /** How many more he has to rate before anything can be said. */ toRate: number; onShelf: number | null };

const isSame = (one: PerfumeView, found: FoundPerfume) => one.externalId === found.externalId && one.source === found.source;

/** For the app. */
export async function checkFound(input: FoundPerfume): Promise<Checked> {
  const found = parseInput(foundPerfume, input);
  const details = await perfumeDetails(found);
  const all = listPerfumes();
  const here = all.find((one) => isSame(one, found));
  const unsaid = (list: { name: string; family: string | null }[]) => list.map((note) => ({ ...note, said: 0 as const }));
  const notes: NotesByPhase | null = here?.notes ?? (details && { top: unsaid(details.notes.top), heart: unsaid(details.notes.heart), base: unsaid(details.notes.base) });
  const rated = all.filter(({ rating, shelf }) => rating !== null && shelf !== "try").length;
  return { notes, words: notes && inPlainWords(notes), match: notes && matchTaste(notes, all satisfies Judged[], here?.id), toRate: Math.max(0, RATED_FOR_TASTE - rated), onShelf: here?.id ?? null };
}

/** For Claude and the API. */
export async function checkPerfume(found: FoundPerfume): Promise<z.output<typeof perfumeCheck>> {
  const { notes, words, match, onShelf } = await checkFound(found);
  const names = (list: { name: string }[]) => list.map(({ name }) => name);
  return { notes: notes && { top: names(notes.top), heart: names(notes.heart), base: names(notes.base) }, match, inWords: words && `${words.story} ${words.suits}`, onShelf };
}
