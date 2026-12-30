// How well a perfume he doesn't know fits his taste, from his own stars and the notes he likes or doesn't. Counting only:
// what he gave other perfumes with these notes, and what he gave the ones most like it.
import { countedAs, noteLook, type NoteRef } from "./perfume-notes";
import { allNotes, countedNotes, isRated, RATED_FOR_TASTE, type GoesBy } from "./perfume-taste";
import { PHASES, type NotesByPhase, type Phase, type Shelf } from "./perfumes";

export type Judged = { id: number; title: string; shelf: Shelf; rating: number | null; buyAgain: boolean | null; notes: NotesByPhase; goesBy?: GoesBy };
type Notes = Record<Phase, readonly NoteRef[]>;

export type NoteReason = { name: string; family: string | null; /** The mean of his stars for perfumes with it. Null when he only said he likes it or doesn't. */ average: number | null; said: 1 | 0 | -1 };
export type Match = {
  /** 0 to 100. 50 is one he could take or leave. */
  percent: number;
  verdict: "strong" | "likely" | "open" | "unlikely";
  /** Too many of its notes are new to him for the figure to mean much. */
  unsure: boolean;
  known: number;
  total: number;
  /** What speaks for it and against it, the strongest first. */
  pros: NoteReason[];
  cons: NoteReason[];
  closest: { id: number; title: string; rating: number; shared: number }[];
};
export const VERDICTS: Record<Match["verdict"], string> = { strong: "Very much you", likely: "Likely for you", open: "Could go either way", unlikely: "Probably not for you" };

/** Halfway between liking and not. */
const MIDDLE = 3;
/** One he wouldn't buy again counts as this much worse than its stars. */
const NOT_AGAIN = 1;
/** One perfume says little about a note: each figure starts from his usual stars, as if he had given them this often already. */
const NOTE_PRIOR = 1.5;
const LIKENESS_PRIOR = 0.35;
/** What saying "liked" or "not for him" about a note is worth, in stars. */
const LIKED = 0.8;
const DISLIKED = -1.2;
/** A family says less about a note he hasn't met than the note itself would. */
const BY_FAMILY = 0.5;
const PHASE_WEIGHT: Record<Phase, number> = { top: 0.8, heart: 1, base: 1.3 };
const STEEPNESS = 1.5;
const REASONS = 4;
/** Under this share of notes he has met, the figure is only a guess. */
const ENOUGH_KNOWN = 0.5;
const TELLS = 0.15;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Null until he has rated enough to have a taste. */
export function matchTaste(notes: Notes, perfumes: Judged[], except?: number): Match | null {
  const rated = perfumes
    .filter((one) => isRated(one) && one.id !== except)
    .map((one) => ({ ...one, stars: one.rating! - (one.buyAgain === false ? NOT_AGAIN : 0), counted: countedNotes(one.notes) }));
  const mine = countedNotes(notes);
  if (rated.length < RATED_FOR_TASTE || mine.length === 0) return null;

  const usual = rated.reduce((sum, { stars }) => sum + stars, 0) / rated.length;
  // Someone who only keeps what he loves has a high usual, and more of the same should still score well.
  const centre = (usual + MIDDLE) / 2;
  const settled = (stars: number[], prior: number) => (stars.reduce((sum, one) => sum + one, 0) + usual * prior) / (stars.length + prior);

  const byNote = new Map<string, number[]>();
  const byFamily = new Map<string, number[]>();
  const said = new Map<string, number>();
  const push = (map: Map<string, number[]>, key: string, value: number) => map.set(key, [...(map.get(key) ?? []), value]);
  for (const { stars, counted, notes: its } of rated) {
    counted.forEach((name) => push(byNote, name, stars));
    new Set(allNotes(its).map((note) => noteLook(note).family)).forEach((family) => push(byFamily, family, stars));
  }
  // What he says about a note counts from every shelf, once a perfume.
  for (const one of perfumes) if (one.goesBy?.counts !== false) for (const note of allNotes(one.notes) as NotesByPhase[Phase]) if (note.said !== 0) said.set(countedAs(note.name), (said.get(countedAs(note.name)) ?? 0) + note.said);

  const judged = new Map<string, NoteReason & { pull: number; weight: number; known: boolean }>();
  for (const phase of PHASES) {
    notes[phase].forEach((note, i) => {
      const name = countedAs(note.name);
      const weight = PHASE_WEIGHT[phase] / (1 + i * 0.25);
      const before = judged.get(name);
      if (before) return void (before.weight = Math.max(before.weight, weight));
      const stars = byNote.get(name);
      const opinion = Math.sign(said.get(name) ?? 0) as 1 | 0 | -1;
      const family = byFamily.get(noteLook(note).family);
      const fromStars = stars ? settled(stars, NOTE_PRIOR) - centre : ((family ? settled(family, NOTE_PRIOR) : usual) - centre) * BY_FAMILY;
      judged.set(name, {
        name, family: note.family, weight, said: opinion,
        average: stars ? stars.reduce((sum, one) => sum + one, 0) / stars.length : null,
        known: stars !== undefined || opinion !== 0,
        pull: fromStars + (opinion === 1 ? LIKED : opinion === -1 ? DISLIKED : 0),
      });
    });
  }
  const all = [...judged.values()];
  const fromNotes = all.reduce((sum, { pull, weight }) => sum + pull * weight, 0) / all.reduce((sum, { weight }) => sum + weight, 0);

  const like = rated.map((one) => {
    const shared = one.counted.filter((name) => judged.has(name)).length;
    return { one, shared, share: shared / (one.counted.length + mine.length - shared || 1) };
  });
  const fromLike = (like.reduce((sum, { one, share }) => sum + one.stars * share, 0) + usual * LIKENESS_PRIOR) / (like.reduce((sum, { share }) => sum + share, 0) + LIKENESS_PRIOR) - centre;

  const percent = clamp(Math.round(100 / (1 + Math.exp(-STEEPNESS * (fromNotes + fromLike) / 2 * 1.5))), 3, 97);
  const known = all.filter((note) => note.known).length;
  const reasons = all.filter((note) => note.known).map((note) => ({ ...note, force: (note.pull - (usual - centre)) * note.weight }));
  const reason = ({ name, family, average, said: opinion }: NoteReason): NoteReason => ({ name, family, average, said: opinion });
  return {
    percent,
    verdict: percent >= 75 ? "strong" : percent >= 58 ? "likely" : percent >= 42 ? "open" : "unlikely",
    unsure: known / all.length < ENOUGH_KNOWN,
    known,
    total: all.length,
    pros: reasons.filter(({ force, said: opinion }) => opinion !== -1 && force > TELLS).sort((a, b) => b.force - a.force).slice(0, REASONS).map(reason),
    cons: reasons.filter(({ force, said: opinion }) => opinion !== 1 && force < -TELLS).sort((a, b) => a.force - b.force).slice(0, REASONS).map(reason),
    closest: like.filter(({ shared }) => shared > 1).sort((a, b) => b.share - a.share).slice(0, 2).map(({ one, shared }) => ({ id: one.id, title: one.title, rating: one.rating!, shared })),
  };
}
