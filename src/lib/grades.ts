// The grade tracker (§4): marks and weights of a module, and what's still needed for a target grade.
// Percentages are whole hundredths (6250 is 62.5%), so sums stay exact.
import { parseDecimal } from "./trading";

export const WHOLE = 100_00;

/** The usual Irish bands, offered as targets. Any other can be typed. */
export const GRADE_BANDS = [
  { target: 40_00, label: "Pass" },
  { target: 50_00, label: "2.2" },
  { target: 60_00, label: "2.1" },
  { target: 70_00, label: "First" },
] as const;
export const DEFAULT_TARGET = GRADE_BANDS[0].target;

/** "2.1" for a target that is one of the bands. */
export const bandOf = (target: number): string | null => GRADE_BANDS.find((band) => band.target === target)?.label ?? null;

export type GradeState = "nothing_yet" | "open" | "secured" | "out_of_reach" | "reached" | "missed";

export type GradeSummary = {
  /** The weight that has a mark, and all that's been added. */
  marked: number;
  planned: number;
  /** Over what's marked so far. */
  average: number | null;
  /** Of the whole module: earned already, and with full marks in everything left. */
  earned: number;
  best: number;
  /** The weight still to come, whether it's been added or not. */
  left: number;
  /** The average needed in what's left, rounded up to 0.1. Can be over 100%. null: nothing is left. */
  needed: number | null;
  state: GradeState;
};

export function gradeSummary(assessments: { weight: number; mark: number | null }[], target: number): GradeSummary {
  const done = assessments.filter((one): one is { weight: number; mark: number } => one.mark !== null);
  const marked = done.reduce((sum, one) => sum + one.weight, 0);
  const planned = assessments.reduce((sum, one) => sum + one.weight, 0);
  // Weight times mark, both in hundredths: exact whole numbers.
  const points = done.reduce((sum, one) => sum + one.weight * one.mark, 0);
  const left = WHOLE - marked;
  const missing = target * WHOLE - points;
  const needed = left === 0 ? null : Math.max(0, Math.ceil(missing / left / 10) * 10);
  let state: GradeState = "open";
  if (left === 0) state = missing <= 0 ? "reached" : "missed";
  else if (missing <= 0) state = "secured";
  else if (missing > left * WHOLE) state = "out_of_reach";
  else if (marked === 0) state = "nothing_yet";
  return { marked, planned, average: marked === 0 ? null : Math.round(points / marked), earned: Math.round(points / WHOLE), best: Math.round((points + left * WHOLE) / WHOLE), left, needed, state };
}

/** The modules' averages together, each counting the same. null without a mark anywhere. */
export function averageOf(modules: Pick<GradeSummary, "average">[]): { average: number; modules: number } | null {
  const averages = modules.flatMap(({ average }) => (average === null ? [] : [average]));
  return averages.length === 0 ? null : { average: Math.round(averages.reduce((sum, one) => sum + one, 0) / averages.length), modules: averages.length };
}

/** "62.5%" */
export const formatPercent = (hundredths: number): string => `${Math.round(hundredths / 10) / 10}%`;

/** "62.5" for a field. */
export const percentInput = (hundredths: number): string => String(hundredths / 100);

/** "68", "67,5%" or "34/50", in hundredths of a percent. null when it isn't a mark from 0 to 100%. */
export function parsePercent(text: string): number | null {
  const parts = text.trim().replace(/%$/, "").split("/");
  if (parts.length > 2) return null;
  const [value, outOf] = parts.map((part) => parseDecimal(part));
  if (value === null || outOf === null || (outOf !== undefined && !(Number(outOf) > 0))) return null;
  const hundredths = Math.round((outOf === undefined ? Number(value) : (Number(value) / Number(outOf)) * 100) * 100);
  return hundredths >= 0 && hundredths <= WHOLE ? hundredths : null;
}

const BAND_WORDS: Record<string, string> = { Pass: "a pass", "2.2": "a 2.2", "2.1": "a 2.1", First: "a First" };
/** "a 2.1", or "55%" for a target between the bands. */
export function targetWords(target: number): string {
  const band = bandOf(target);
  return band ? BAND_WORDS[band] : formatPercent(target);
}

/** What's still to come: "the exam" by its own name when it's the only thing left, else "the rest". */
export function restOf(assessments: { name: string; weight: number; mark: number | null }[], left: number): string {
  const open = assessments.filter((one) => one.mark === null);
  return open.length === 1 && open[0].weight === left ? open[0].name : "the rest";
}
