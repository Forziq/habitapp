// What his stars say about notes, which perfumes are close to each other, and where one sits among the rest. Counting only.
import { countedAs, noteLook, type NoteRef, type ScentFamily } from "./perfume-notes";
import { CHEAP, isKin, isVault, PHASES, type NotesByPhase, type Phase, type Shelf } from "./perfumes";

type Rated = { id: number; name: string; house: string; originalId: number | null; shelf: Shelf; rating: number | null; notes: NotesByPhase; goesBy?: GoesBy };

export const allNotes = (notes: Record<Phase, readonly NoteRef[]>): NoteRef[] => PHASES.flatMap((phase) => notes[phase]);
/** Its notes as they are counted, once each. */
export const countedNotes = (notes: Record<Phase, readonly NoteRef[]>): string[] => [...new Set(allNotes(notes).map(({ name }) => countedAs(name)))];

/** Whether his taste goes by this one. other: the version it's rated against, when there is one. cheap: only the bottle was at fault. */
export type GoesBy = { counts: boolean; other: number | null; cheap: boolean };
type Version = { id: number; name: string; house: string; originalId: number | null; shelf: Shelf; rating: number | null; intense: boolean; feel: string[] };

const starsOf = ({ shelf, rating }: Pick<Version, "shelf" | "rating">): number | null => (shelf === "try" ? null : rating);

/**
 * An original and Essence Vault's versions of it are one smell, so his taste goes by the one he rates highest: the original
 * when they're level. A version whose original he hasn't rated counts too, unless he said it smells cheap.
 */
export function goesBy(perfume: Version, all: Version[]): GoesBy {
  const mine = starsOf(perfume);
  const kin = all.filter((one) => isKin(one, perfume) && starsOf(one) !== null);
  const originalRated = !isVault(perfume.house) ? mine !== null : kin.some((one) => !isVault(one.house));
  const isOut = (one: Version) => isVault(one.house) && !originalRated && one.feel.includes(CHEAP);
  const best = (a: Version, b: Version) => (starsOf(b) ?? 0) - (starsOf(a) ?? 0) || Number(isVault(a.house)) - Number(isVault(b.house)) || Number(b.intense) - Number(a.intense) || a.id - b.id;
  const rival = kin.filter((one) => !isOut(one)).sort(best).at(0);
  if (isOut(perfume)) return { counts: false, other: rival?.id ?? null, cheap: true };
  if (!rival) return { counts: true, other: null, cheap: false };
  // An original without stars still says which of its notes he likes.
  const counts = mine === null ? !isVault(perfume.house) : best(perfume, rival) < 0;
  return { counts, other: mine === null && counts ? null : rival.id, cheap: false };
}

/** One he hasn't tried has nothing to say, even if it still has the stars from before. */
export const isRated = <T extends Pick<Rated, "rating" | "shelf" | "goesBy">>(perfume: T): perfume is T & { rating: number } => perfume.rating !== null && perfume.shelf !== "try" && perfume.goesBy?.counts !== false;

export type NoteScore = { name: string; family: string | null; average: number; count: number };
/** "Your taste" says nothing before this many are rated. */
export const RATED_FOR_TASTE = 5;
const PERFUMES_FOR_A_NOTE = 2;

/** Every note in two or more rated perfumes with the mean of their stars, best first. except: one perfume to leave out. */
export function noteScores(perfumes: Rated[], except?: number): NoteScore[] {
  const seen = new Map<string, { family: string | null; ratings: number[] }>();
  for (const perfume of perfumes) {
    if (!isRated(perfume) || perfume.id === except) continue;
    const once = new Map(allNotes(perfume.notes).map(({ name, family }) => [countedAs(name), family]));
    for (const [name, family] of once) {
      if (!seen.has(name)) seen.set(name, { family, ratings: [] });
      seen.get(name)!.ratings.push(perfume.rating);
    }
  }
  return [...seen]
    .filter(([, { ratings }]) => ratings.length >= PERFUMES_FOR_A_NOTE)
    .map(([name, { family, ratings }]) => ({ name, family, average: ratings.reduce((sum, one) => sum + one, 0) / ratings.length, count: ratings.length }))
    .sort((a, b) => b.average - a.average || b.count - a.count || a.name.localeCompare(b.name));
}

/** The same for kinds of smell: each perfume counts once for every family in it. */
export function familyScores(perfumes: Rated[]): { family: ScentFamily; average: number; count: number }[] {
  const seen = new Map<ScentFamily, number[]>();
  for (const perfume of perfumes.filter(isRated)) {
    for (const family of new Set(allNotes(perfume.notes).map((note) => noteLook(note).family))) seen.set(family, [...(seen.get(family) ?? []), perfume.rating!]);
  }
  return [...seen]
    .filter(([, ratings]) => ratings.length >= PERFUMES_FOR_A_NOTE)
    .map(([family, ratings]) => ({ family, average: ratings.reduce((sum, one) => sum + one, 0) / ratings.length, count: ratings.length }))
    .sort((a, b) => b.average - a.average || b.count - a.count);
}

const SIDE = 3;
/** The three he rates highest and lowest. Null until there is enough to tell them apart. */
export function taste(perfumes: Rated[]): { highest: NoteScore[]; lowest: NoteScore[] } | null {
  if (perfumes.filter(isRated).length < RATED_FOR_TASTE) return null;
  const scores = noteScores(perfumes);
  if (scores.length < SIDE * 2) return null;
  return { highest: scores.slice(0, SIDE), lowest: scores.slice(-SIDE).reverse() };
}

/** What his other perfumes say about this one's notes: the best three and the worst two, when there are more. */
export function knownNotes(perfume: Rated, all: Rated[]): NoteScore[] {
  const mine = new Set(countedNotes(perfume.notes));
  const scores = noteScores(all, perfume.id).filter(({ name }) => mine.has(name));
  return scores.length > 5 ? [...scores.slice(0, 3), ...scores.slice(-2)] : scores;
}

/** The three with the most notes in common, by share. Not its own other versions: they have a card. */
export function closest<T extends Rated>(perfume: Rated, all: T[]): { perfume: T; shared: number }[] {
  const mine = countedNotes(perfume.notes);
  return all
    .filter((other) => other.id !== perfume.id && !isKin(other, perfume))
    .map((other) => {
      const its = countedNotes(other.notes);
      const shared = its.filter((name) => mine.includes(name)).length;
      return { perfume: other, shared, share: shared / (its.length + mine.length - shared || 1) };
    })
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.share - a.share)
    .slice(0, 3)
    .map(({ perfume: other, shared }) => ({ perfume: other, shared }));
}

/** How warm (−1 fresh, 1 warm) and how deep (−1 light, 1 deep) each family is. */
const LEANS: Record<ScentFamily, [warm: number, deep: number]> = {
  citrus: [-1, -0.9], water: [-1, -0.5], herbal: [-0.6, -0.2], green: [-0.7, -0.5], fruity: [0.15, -0.6], floral: [0, -0.3], spicy: [0.6, 0.3],
  sweet: [1, 0.35], woody: [0.15, 0.7], resin: [0.7, 0.8], earthy: [0.1, 1], musk: [-0.1, 0.1], smoke: [0.4, 1],
};
/** The dry-down is what stays, so it counts a little more. */
const BASE_COUNTS = 1.3;

export function leanOf(notes: NotesByPhase): [number, number] {
  const sum = [0, 0];
  let weight = 0;
  for (const phase of PHASES) {
    for (const note of notes[phase]) {
      const counts = phase === "base" ? BASE_COUNTS : 1;
      LEANS[noteLook(note).family].forEach((value, i) => (sum[i] += value * counts));
      weight += counts;
    }
  }
  return [sum[0] / weight, sum[1] / weight];
}

export type Character = { families: { family: ScentFamily; notes: NoteRef[] }[]; /** From 0 to 100 between the freshest and the warmest on his shelves, and the lightest and the deepest. Null with nothing to compare it to. */ scales: { warm: number; deep: number } | null };

const FAMILIES_SHOWN = 5;
export function character(perfume: { notes: NotesByPhase }, all: { notes: NotesByPhase }[]): Character {
  const families = [...Map.groupBy(allNotes(perfume.notes), (note) => noteLook(note).family)].map(([family, notes]) => ({ family, notes })).sort((a, b) => b.notes.length - a.notes.length).slice(0, FAMILIES_SHOWN);
  const others = all.filter(({ notes }) => allNotes(notes).length > 0).map(({ notes }) => leanOf(notes));
  const me = leanOf(perfume.notes);
  const place = (axis: 0 | 1) => {
    const values = [...others.map((lean) => lean[axis]), me[axis]];
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return high === low ? 50 : Math.round(6 + ((me[axis] - low) / (high - low)) * 88);
  };
  return { families, scales: others.length > 1 ? { warm: place(0), deep: place(1) } : null };
}

/** How two versions differ, by their notes. */
export function compareNotes(mine: NotesByPhase, other: NotesByPhase): { both: NoteRef[]; mine: NoteRef[]; other: NoteRef[] } {
  const once = (notes: NotesByPhase) => [...new Map(allNotes(notes).map(({ name, family }) => [countedAs(name), { name: countedAs(name), family }])).values()];
  const [a, b] = [once(mine), once(other)];
  const has = (list: NoteRef[], name: string) => list.some((note) => note.name === name);
  return { both: a.filter(({ name }) => has(b, name)), mine: a.filter(({ name }) => !has(b, name)), other: b.filter(({ name }) => !has(a, name)) };
}
