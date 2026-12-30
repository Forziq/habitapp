// Everything Claude needs to suggest a perfume, in one answer and as few words as it takes (get_perfume_taste).
import { z } from "zod";
import { FAMILY_LABELS } from "@/lib/perfume-notes";
import { familyScores, noteScores } from "@/lib/perfume-taste";
import { gapsIn } from "@/lib/perfume-gaps";
import { isKin, PHASES, SHELVES } from "@/lib/perfumes";
import { listPerfumes, versionsToAdd, type PerfumeView } from "./perfumes";

/** More counted notes than this on either side say little. */
const NOTES_EACH_WAY = 20;

/** How Egor wants a perfume suggested. */
export const HOW_TO_SUGGEST =
  "When he doesn't say what for, start with missing, his biggest gap first: say which one each suggestion fills, prefer one that fills several, and name what is in toTry before anything new. When he does say, follow that and mention the gap it fills, if any. Parfum, extrait, eau de parfum and anything called Intense; lighter ones only if he asks or nothing stronger exists. Right beside each one, name its Essence Vault version when there is one: the Intense one first, with its number, and the usual one only if there is no Intense (find_perfume with the name and “Essence Vault” finds them). Never suggest a version marked likedLess: he likes the smell and not that copy, so name the original. Give the reason for each from his own ratings and notes. Never suggest what he owns, nor anything he wouldn't buy again. Add one to To try only when he says so.";

const list = z.string().optional();
const score = z.object({ stars: z.number(), in: z.number().int().describe("How many rated perfumes it is in.") });
export const perfumeTaste = z.object({
  perfumes: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      house: list,
      strength: list,
      shelf: z.enum(SHELVES).describe("own: he has it. tried: never had it. owned: had it and finished it. try: to try."),
      stars: z.number().optional().describe("0.5 to 5."),
      line: list.describe("His own words about it."),
      top: list.describe("Opening notes, the strongest first."),
      heart: list,
      base: list.describe("Dry-down notes."),
      liked: list.describe("Notes in it he likes."),
      disliked: list.describe("Notes in it that aren't for him."),
      feel: z.array(z.string()).optional(),
      wear: z.array(z.string()).optional().describe("When he'd wear it."),
      wearByClaude: z.array(z.string()).optional().describe("When Claude would. He hasn't said so himself."),
      leftOut: list.describe("Why its stars, taps and liked notes say nothing about his taste."),
      buyAgain: z.boolean().optional().describe("false: never suggest it, or anything much like it."),
      inspiredBy: list.describe("For one of Essence Vault's: the original."),
      vault: z.array(z.object({ name: z.string(), intense: z.boolean(), has: z.enum(SHELVES).optional().describe("The shelf of his it is on. Left out: not on his shelves."), likedLess: z.literal(true).optional().describe("He rates the original higher.") })).optional().describe("Essence Vault's versions of it, Intense first."),
    }),
  ).describe("What is empty is left out."),
  notes: z.object({ highest: z.array(score.extend({ note: z.string() })), lowest: z.array(score.extend({ note: z.string() })) }).describe("The mean of his stars for each note in two or more rated perfumes."),
  families: z.array(score.extend({ family: z.string() })).describe("The same by kind of smell, best first."),
  missing: z
    .array(z.object({ when: z.string(), badly: z.array(z.string()).optional().describe("What he owns for it and doesn't rate 3 stars."), toTry: z.array(z.string()).optional().describe("On To try already, and would fill it.") }))
    .describe("What he owns nothing good for, the biggest gap first."),
});

const joined = (names: string[]) => (names.length > 0 ? names.join(", ") : undefined);
const some = <T>(items: T[]) => (items.length > 0 ? items : undefined);
const mean = (value: number) => Math.round(value * 10) / 10;

function toTaste(perfume: PerfumeView, all: PerfumeView[]): z.input<typeof perfumeTaste>["perfumes"][number] {
  const { id, title, house, strength, shelf, rating, take, notes, feel, wear, wearByClaude, buyAgain, vault, originalId, goesBy } = perfume;
  const said = (value: 1 | -1) => joined([...new Set(PHASES.flatMap((phase) => notes[phase]).filter((note) => note.said === value).map((note) => note.name))]);
  const versions = [
    ...all.filter((one) => one.vault && isKin(one, perfume)).map((one) => ({ name: one.title, intense: one.intense, has: one.shelf, ...(!one.goesBy.counts && one.goesBy.other === id && one.rating !== null && one.rating < (rating ?? 0) && { likedLess: true as const }) })),
    ...versionsToAdd(perfume, all).map(({ name, number, intense }) => ({ name: `${name}${intense ? " Intense" : ""}${number ? `, No. ${number}` : ""}`, intense })),
  ].sort((a, b) => Number(b.intense) - Number(a.intense));
  const [top, heart, base] = PHASES.map((phase) => joined(notes[phase].map((note) => note.name)));
  const better = all.find((one) => one.id === goesBy.other);
  const leftOut = goesBy.counts ? undefined : goesBy.cheap ? "He says it smells cheap, which is the bottle and not the smell." : `His taste goes by ${better?.title}${better?.house ? ` by ${better.house}` : ""}.`;
  return {
    id, name: title, house: house || undefined, strength: strength || undefined, shelf,
    stars: shelf === "try" ? undefined : (rating ?? undefined), line: take || undefined,
    top, heart, base, liked: said(1), disliked: said(-1), feel: some(feel), wear: some(wear), wearByClaude: some(wearByClaude), leftOut,
    buyAgain: shelf === "owned" ? (buyAgain ?? undefined) : undefined,
    inspiredBy: vault ? all.find((one) => one.id === originalId)?.title : undefined,
    vault: vault ? undefined : some(versions),
  };
}

export function getPerfumeTaste(): z.input<typeof perfumeTaste> {
  const all = listPerfumes();
  const notes = noteScores(all).map(({ name, average, count }) => ({ note: name, stars: mean(average), in: count }));
  const half = Math.ceil(notes.length / 2);
  return {
    perfumes: all.map((perfume) => toTaste(perfume, all)),
    notes: { highest: notes.slice(0, Math.min(NOTES_EACH_WAY, half)), lowest: notes.slice(half).slice(-NOTES_EACH_WAY).reverse() },
    families: familyScores(all).map(({ family, average, count }) => ({ family: FAMILY_LABELS[family], stars: mean(average), in: count })),
    missing: gapsIn(all).map(({ when, badly, toTry }) => ({ when, badly: some(badly), toTry: some(toTry) })),
  };
}
