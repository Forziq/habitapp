// From a perfume's notes to its colours: a blend for each phase, its page's background and the colour of its buttons.
// Everything is worked out in OKLab, where the same lightness looks equally light in every colour.
import { contrast } from "./accent";
import { noteLook, type NoteRef } from "./perfume-notes";
import { PHASES, type Phase } from "./perfumes";

type Lab = [lightness: number, a: number, b: number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function toLab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

function toHex([L, a, b]: Lab): string {
  const l = (L + 0.3963 * a + 0.2158 * b) ** 3;
  const m = (L - 0.1056 * a - 0.0639 * b) ** 3;
  const s = (L - 0.0895 * a - 1.2915 * b) ** 3;
  const channels = [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2684 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s];
  return `#${channels.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, v)))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const strength = ([, a, b]: Lab) => Math.hypot(a, b);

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

/** The same hue at a set lightness, and no stronger than `most`. */
function tone(hex: string, lightness: number, most: number): string {
  const lab = toLab(hex);
  const keep = Math.min(1, most / (strength(lab) || 1));
  return toHex([lightness, lab[1] * keep, lab[2] * keep]);
}

/** Light enough, or dark enough, that words on it always read. */
const LIGHT_GROUND = [0.87, 0.82, 0.79];
const DARK_GROUND = [0.37, 0.33, 0.29];
const ACCENT_STRENGTH = 0.15;
const ON_WHITE = 7;
const ON_DARK = 9.5;
const DARKEST = "#070a12";

export type ScentColours = {
  /** Its three blends, top to base: what is in the bottle and in the curves. */
  liquid: [string, string, string];
  light: [string, string, string];
  dark: [string, string, string];
  /** The four values an accent is made of (accent.ts). Null without notes: the page keeps his own accent. */
  accent: { light: string; dark: string; onLight: string; onDark: string } | null;
};

export function scentColours(notes: Notes): ScentColours {
  const liquid = phaseColours(notes);
  const ground = (levels: number[], most: number) => liquid.map((colour, i) => tone(colour, levels[i], most)) as [string, string, string];
  const colours = { liquid, light: ground(LIGHT_GROUND, 0.12), dark: ground(DARK_GROUND, 0.13) };
  if (PHASES.every((phase) => notes[phase].length === 0)) return { ...colours, accent: null };
  const lead = liquid.filter((_, i) => notes[PHASES[i]].length > 0).sort((a, b) => strength(toLab(b)) - strength(toLab(a)))[0];
  let light = 0.6;
  while (light > 0.2 && contrast(tone(lead, light, ACCENT_STRENGTH), "#ffffff") < ON_WHITE) light -= 0.01;
  let dark = 0.7;
  while (dark < 0.96 && contrast(tone(lead, dark, ACCENT_STRENGTH), DARKEST) < ON_DARK) dark += 0.01;
  return { ...colours, accent: { light: tone(lead, light, ACCENT_STRENGTH), dark: tone(lead, dark, ACCENT_STRENGTH), onLight: "#ffffff", onDark: "#0b0d12" } };
}

/** CSS for a <style> element on a perfume's page: its colours, and its accent in place of his own. All of it is made here, so nothing typed gets in. */
export function scentStyle(notes: Notes): string {
  const { liquid, light, dark, accent } = scentColours(notes);
  const own = liquid.map((colour, i) => `--p${i + 1}:${colour};--g${i + 1}:light-dark(${light[i]},${dark[i]})`).join(";");
  // Twice the :root, so it wins over the one in the layout whichever comes first.
  return `:root:root{${own}${accent ? `;--accent-light:${accent.light};--accent-dark:${accent.dark};--on-accent-light:${accent.onLight};--on-accent-dark:${accent.onDark}` : ""}}`;
}
