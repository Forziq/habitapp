// From a perfume's notes to its colours: a blend for each phase, its page's background and the colour of its buttons.
import { strength, toHex, toLab, type Lab } from "./oklab";
import { pageColours, pageStyle, type PageColours } from "./page-colours";
import { noteLook, type NoteRef } from "./perfume-notes";
import { PHASES, type Phase } from "./perfumes";

/** Nothing is known about this phase. */
const EMPTY = "#8f98aa";
const COUNTED = 5;
const MOST_PUT_BACK = 2.2;

/** The first note counts most. What mixing takes out of the colour is put back. */
export function blend(notes: readonly NoteRef[]): string {
  if (notes.length === 0) return EMPTY;
  const parts = notes.slice(0, COUNTED).map((note, i) => ({ lab: toLab(noteLook(note).colour), weight: 1 / (i * 1.1 + 1) }));
  const total = parts.reduce((sum, { weight }) => sum + weight, 0);
  const mean = (of: (lab: Lab) => number) => parts.reduce((sum, { lab, weight }) => sum + of(lab) * weight, 0) / total;
  const mixed: Lab = [mean((lab) => lab[0]), mean((lab) => lab[1]), mean((lab) => lab[2])];
  const more = Math.min(MOST_PUT_BACK, mean(strength) / (strength(mixed) || 1));
  return toHex([mixed[0], mixed[1] * more, mixed[2] * more]);
}

type Notes = Record<Phase, readonly NoteRef[]>;
export const phaseColours = (notes: Notes): [top: string, heart: string, base: string] => [blend(notes.top), blend(notes.heart), blend(notes.base)];

export function scentColours(notes: Notes): PageColours {
  const own = phaseColours(notes);
  return pageColours(own, own.filter((_, i) => notes[PHASES[i]].length > 0));
}

export const scentStyle = (notes: Notes): string => pageStyle(scentColours(notes));
