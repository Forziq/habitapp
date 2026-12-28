// A poster's three main colours, for the page that opens from it.
import { pixelLab, strength, toHex, type Lab } from "./oklab";
import { pageColours, pageStyle, type Three } from "./page-colours";

/** Pixels within one step of each other count as one colour. */
const STEP = [0.12, 0.05, 0.05];
const NEAR_BLACK = 0.22;
const NEAR_WHITE = 0.93;
/** Under this a colour passes for grey. */
const GREY = 0.03;
/** Two picks nearer than this would look the same on the page. */
const APART = 0.09;
/** Colour under this share of a poster is a detail: the letters of a title. */
const LEAST = 0.01;

/** Its main colours by area and strength, from RGB pixels: three, or none when it's grey. */
export function mainColours(rgb: Uint8Array): Three | [] {
  const groups = new Map<string, { sum: Lab; count: number }>();
  for (let at = 0; at + 2 < rgb.length; at += 3) {
    const lab = pixelLab(rgb[at], rgb[at + 1], rgb[at + 2]);
    const key = lab.map((value, i) => Math.round(value / STEP[i])).join();
    const group = groups.get(key) ?? { sum: [0, 0, 0], count: 0 };
    lab.forEach((value, i) => (group.sum[i] += value));
    group.count++;
    groups.set(key, group);
  }
  const total = rgb.length / 3;
  const all = [...groups.values()].map(({ sum, count }) => ({ lab: sum.map((value) => value / count) as Lab, share: count / total })).filter(({ share }) => share >= LEAST);
  const inside = all.filter(({ lab }) => lab[0] > NEAR_BLACK && lab[0] < NEAR_WHITE);
  const coloured = (list: typeof all) => list.filter(({ lab }) => strength(lab) >= GREY);
  // Near-black and near-white only when there is nothing else.
  const pool = coloured(inside).length > 0 ? inside : all;
  if (coloured(pool).length === 0) return [];
  const ranked = pool.sort((a, b) => weight(b) - weight(a));
  const picked: Lab[] = [];
  for (const { lab } of ranked) if (picked.length < 3 && picked.every((one) => distance(one, lab) >= APART)) picked.push(lab);
  // One of them always has some colour, so the page's accent does too.
  if (picked.every((lab) => strength(lab) < GREY)) picked[picked.length - 1] = ranked.find(({ lab }) => strength(lab) >= GREY)!.lab;
  return [0, 1, 2].map((i) => toHex(picked[i] ?? picked[i % picked.length])) as Three;
}

const weight = ({ lab, share }: { lab: Lab; share: number }) => Math.sqrt(share) * (0.02 + strength(lab));
const distance = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const HEX = /^#[0-9a-f]{6}$/;
/** The page's own colours as CSS, or null when the poster has none: it keeps the app's look then. */
export function posterStyle(colours: readonly string[] | null): string | null {
  return colours?.length === 3 && colours.every((colour) => HEX.test(colour)) ? pageStyle(pageColours(colours as unknown as Three)) : null;
}
