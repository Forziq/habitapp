// The colours a page takes from what it's about, a perfume's notes: its background in light and dark, and an accent that
// always reads on it. A title's page is made in poster-colours.ts.
import { contrast } from "./accent";
import { strength, tone, toLab } from "./oklab";

export type Three = [string, string, string];

/** Light enough, or dark enough, that words on it always read. */
const LIGHT_GROUND = [0.87, 0.82, 0.79];
const DARK_GROUND = [0.37, 0.33, 0.29];
export const ACCENT_STRENGTH = 0.15;
const ON_WHITE = 7;
const ON_DARK = 9.5;
const DARKEST = "#070a12";

export type PageColours = {
  /** The three it's made of: a perfume's blends from top to base. */
  own: Three;
  light: Three;
  dark: Three;
  /** The four values an accent is made of (accent.ts). Null: the page keeps his own. */
  accent: { light: string; dark: string; onLight: string; onDark: string } | null;
};

/** An accent made of one colour, for light and dark: dark or light enough to read. */
export function leadAccent(lead: string): NonNullable<PageColours["accent"]> {
  let light = 0.6;
  while (light > 0.2 && contrast(tone(lead, light, ACCENT_STRENGTH), "#ffffff") < ON_WHITE) light -= 0.01;
  let dark = 0.7;
  while (dark < 0.96 && contrast(tone(lead, dark, ACCENT_STRENGTH), DARKEST) < ON_DARK) dark += 0.01;
  return { light: tone(lead, light, ACCENT_STRENGTH), dark: tone(lead, dark, ACCENT_STRENGTH), onLight: "#ffffff", onDark: "#0b0d12" };
}

/** `leads`: the ones its accent may come from. The strongest wins. */
export function pageColours(own: Three, leads: readonly string[] = own): PageColours {
  const ground = (levels: number[], most: number) => own.map((colour, i) => tone(colour, levels[i], most)) as Three;
  const lead = [...leads].sort((a, b) => strength(toLab(b)) - strength(toLab(a))).at(0);
  return { own, light: ground(LIGHT_GROUND, 0.12), dark: ground(DARK_GROUND, 0.13), accent: lead === undefined ? null : leadAccent(lead) };
}

/** CSS for a <style> element on the page: its colours, and its accent in place of his own. All of it is made here, so nothing typed gets in. */
export function pageStyle({ own, light, dark, accent }: PageColours): string {
  const values = own.map((colour, i) => `--p${i + 1}:${colour};--g${i + 1}:light-dark(${light[i]},${dark[i]})`).join(";");
  // Twice the :root, so it wins over the one in the layout whichever comes first.
  return `:root:root{${values}${accent ? `;--accent-light:${accent.light};--accent-dark:${accent.dark};--on-accent-light:${accent.onLight};--on-accent-dark:${accent.onDark}` : ""}}`;
}
