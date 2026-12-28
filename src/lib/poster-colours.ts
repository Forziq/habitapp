// The strongest colours of a poster, and the page that opens from it: its ground (poster-ground.ts) and its buttons.
import { accentShades, contrast } from "./accent";
import { pixelLab, strength, toHex, toLab, tone, type Lab } from "./oklab";
import { ACCENT_STRENGTH, leadAccent } from "./page-colours";
import { isGround, READS, STOPS, type Ground } from "./poster-ground";

const NEAR_BLACK = 0.22;
const NEAR_WHITE = 0.95;
/** Under this a colour passes for grey. */
const GREY = 0.04;
/** From this share of a poster on, more of a colour counts for nothing: its strength decides. */
const ENOUGH = 0.02;
/** Under this share it's a detail: the letters of a title. */
const LEAST = 0.008;
/** Hues this near to each other are one colour, in light and in shade. */
const ONE_HUE = Math.PI / 8;
const HUES = 24;
const MOST = 3;

const hueOf = ([, a, b]: Lab) => Math.atan2(b, a);
const hueApart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Up to three, the strongest first, from RGB pixels. None when it's grey. */
export function mainColours(rgb: Uint8Array): string[] {
  const all: Lab[] = [];
  for (let at = 0; at + 2 < rgb.length; at += 3) all.push(pixelLab(rgb[at], rgb[at + 1], rgb[at + 2]));
  const coloured = all.filter((lab) => strength(lab) >= GREY).sort((a, b) => strength(b) - strength(a));
  const [least, enough] = [Math.ceil(all.length * LEAST), Math.ceil(all.length * ENOUGH)];
  const lit = coloured.filter(([lightness]) => lightness > NEAR_BLACK && lightness < NEAR_WHITE);
  // Near-black and near-white only when there is nothing else.
  const pool = lit.length >= least ? lit : coloured;
  const found = Array.from({ length: HUES }, (_, i) => (i / HUES) * 2 * Math.PI).flatMap((hue) => {
    const own = pool.filter((lab) => hueApart(hueOf(lab), hue) <= ONE_HUE).slice(0, enough);
    if (own.length < least) return [];
    const lab = [0, 1, 2].map((i) => own.reduce((sum, one) => sum + one[i], 0) / own.length) as Lab;
    return [{ lab, weight: strength(lab) * (own.length / enough) }];
  });
  const picked: Lab[] = [];
  for (const { lab } of found.sort((a, b) => b.weight - a.weight)) if (picked.length < MOST && picked.every((one) => hueApart(hueOf(one), hueOf(lab)) > 2 * ONE_HUE)) picked.push(lab);
  return picked.map(toHex);
}

/** What can be pressed has to stand out from the ground; words in its colour have to read. */
const STANDS_OUT = 3;
const HEX = /^#[0-9a-f]{6}$/;

/** The poster's strongest colour, or his own accent when it's grey, for both appearances: sheets keep the app's. */
function accentOn({ colours, side }: Ground, lead: string | undefined, own: string) {
  const saved = accentShades(own);
  const start = lead ? leadAccent(lead) : { light: saved.light.accent, dark: saved.dark.accent, onLight: saved.light.on, onDark: saved.dark.on };
  const away = (colour: string, least: number) => {
    const [lightness, ...rest] = toLab(colour);
    const step = side === "dark" ? 0.01 : -0.01;
    let next = colour;
    for (let at = lightness + step; at > 0 && at < 1 && colours.some((stop) => contrast(next, stop) < least); at += step) next = tone(colour, at, lead ? ACCENT_STRENGTH : strength([lightness, ...rest]));
    return next;
  };
  const accent = { ...start, [side]: away(start[side], STANDS_OUT) };
  return { ...accent, words: away(accent[side], READS) };
}

export type PosterPage = { css: string; side: Ground["side"]; top: string };

/** The page's colours as CSS, or null without a poster: it keeps the app's look then. Everything in it is made here, so nothing typed gets in. */
export function posterPage(colours: readonly string[] | null, ground: Ground | null, ownAccent: string): PosterPage | null {
  if (!isGround(ground)) return null;
  const { light, dark, onLight, onDark, words } = accentOn(ground, colours?.find((colour) => HEX.test(colour)), ownAccent);
  const [top, bottom] = [ground.colours[0], ground.colours.at(-1)!];
  const stops = ground.colours.map((colour, i) => `${colour} ${STOPS[i]}%`).join(",");
  // Twice the :root, so it wins over the one in the layout whichever comes first.
  const css = `:root:root{--ground:${top};--page-top:${top};--page-foot:${bottom};--page-sky:linear-gradient(in oklab,${stops});--accent-light:${light};--accent-dark:${dark};--on-accent-light:${onLight};--on-accent-dark:${onDark};--accent-words:${words}}`;
  return { css, side: ground.side, top };
}
