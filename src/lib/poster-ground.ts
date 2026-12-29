// A title's page from its poster's top to its bottom: seven colours of the picture's background, pulled darker or lighter
// just far enough that one colour of words reads on all of them.
import { contrast } from "./accent";
import { pixelLab, toHex, toLab, type Lab } from "./oklab";

export type Side = "light" | "dark";
/** Top to bottom, as the page shows them, and whether the page counts as a light or a dark one. */
export type Ground = { colours: string[]; side: Side };

export const BANDS = 7;
/** Where each colour stands on the page, in per cent from the top. */
export const STOPS = [0, 14, 30, 46, 62, 80, 100];
/** The page's quiet words (page-wash.css): they need the most from the ground. */
export const QUIET: Record<Side, string> = { light: "#26314a", dark: "#d3dae6" };
export const READS = 4.5;

/** The background shows beside what a poster is about: this much of its width on either side. */
const EDGE = 1 / 6;
/** Corners cut round in the picture itself, as a part of its width. */
const CORNER = 0.09;
const NEAR_BLACK = 0.2;
const NEAR_WHITE = 0.93;
/** One flat colour: this near to its middle value, in this much of the line. */
const FLAT = 0.05;
const MOSTLY = 0.95;
/** A border is never wider than this part of the picture. */
const BORDER_MOST = 0.2;

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];
const median = (pixels: Lab[]): Lab => [0, 1, 2].map((i) => middle(pixels.map((lab) => lab[i]))) as Lab;
const apart = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

type Box = { left: number; top: number; right: number; bottom: number };

/** The picture inside a plain black or white border, when it has one all the way round. Its sides may differ in width. */
function inside(at: (x: number, y: number) => Lab, width: number, height: number): Box {
  const box: Box = { left: 0, top: 0, right: width, bottom: height };
  // A corner cut round isn't part of the line.
  const cut = Math.round(width * CORNER);
  const line = (side: keyof Box): Lab[] => {
    const across = side === "top" || side === "bottom";
    const [from, to] = across ? [box.left, box.right] : [box.top, box.bottom];
    const still = side === "top" || side === "left" ? box[side] : box[side] - 1;
    return Array.from({ length: Math.max(1, to - from - 2 * cut) }, (_, i) => (across ? at(from + cut + i, still) : at(still, from + cut + i)));
  };
  const plain = (pixels: Lab[]): Lab | null => {
    const colour = median(pixels);
    if (colour[0] > NEAR_BLACK && colour[0] < NEAR_WHITE) return null;
    return pixels.filter((lab) => apart(lab, colour) < FLAT).length >= pixels.length * MOSTLY ? colour : null;
  };
  const sides = ["top", "bottom", "left", "right"] as const;
  const edges = sides.map((side) => plain(line(side)));
  const border = edges[0];
  // A sky that is white, or a foot that is black, isn't a border: that goes all the way round in one colour.
  if (!border || edges.some((edge) => !edge || apart(edge, border) > FLAT)) return box;
  const same = (side: keyof Box) => {
    const colour = plain(line(side));
    return colour !== null && apart(colour, border) <= FLAT;
  };
  for (const side of sides) {
    const most = Math.floor((side === "top" || side === "bottom" ? height : width) * BORDER_MOST);
    for (let gone = 0; gone < most && same(side); gone++) box[side] += side === "top" || side === "left" ? 1 : -1;
  }
  return box;
}

/** The background from top to bottom in its true colours, from the RGB pixels of a poster. */
export function backgroundBands(rgb: Uint8Array, width: number, height: number): string[] {
  const at = (x: number, y: number) => pixelLab(rgb[(y * width + x) * 3], rgb[(y * width + x) * 3 + 1], rgb[(y * width + x) * 3 + 2]);
  const { left, top, right, bottom } = inside(at, width, height);
  const [wide, high] = [right - left, bottom - top];
  const corner = wide * CORNER;
  const isCorner = (x: number, y: number) => Math.min(x - left, right - 1 - x) < corner && Math.min(y - top, bottom - 1 - y) < corner;
  const edge = Math.max(1, Math.round(wide * EDGE));
  return Array.from({ length: BANDS }, (_, band) => {
    const pixels: Lab[] = [];
    for (let y = top + Math.floor((band * high) / BANDS); y < top + Math.floor(((band + 1) * high) / BANDS); y++)
      for (let i = 0; i < edge; i++) for (const x of [left + i, right - 1 - i]) if (!isCorner(x, y)) pixels.push(at(x, y));
    return toHex(median(pixels));
  });
}

/** Every colour dimmed, or lifted, by the same share: their order and hues stay, and the ones furthest off move the most. */
function pulled(lab: Lab, side: Side, keep: number): Lab {
  return [side === "dark" ? lab[0] * keep : 1 - (1 - lab[0]) * keep, lab[1] * keep, lab[2] * keep];
}

function pull(labs: Lab[], side: Side): { colours: string[]; most: number } {
  for (let keep = 1; ; keep -= 0.005) {
    const moved = labs.map((lab) => pulled(lab, side, keep));
    const colours = moved.map(toHex);
    if (keep <= 0 || colours.every((colour) => contrast(colour, QUIET[side]) >= READS)) return { colours, most: Math.max(...moved.map((lab, i) => Math.abs(lab[0] - labs[i][0]))) };
  }
}

/** The page's own colours: light or dark, whichever is nearer to the poster. */
export function groundOf(bands: readonly string[]): Ground {
  const labs = bands.map(toLab);
  const [light, dark] = [pull(labs, "light"), pull(labs, "dark")];
  return dark.most <= light.most ? { colours: dark.colours, side: "dark" } : { colours: light.colours, side: "light" };
}

/** As CSS, from top to bottom. */
export const skyOf = ({ colours }: Ground): string => `linear-gradient(in oklab,${colours.map((colour, i) => `${colour} ${STOPS[i]}%`).join(",")})`;

const HEX = /^#[0-9a-f]{6}$/;
export const isGround = (ground: Ground | null): ground is Ground => ground !== null && ground.colours.length === BANDS && ground.colours.every((colour) => HEX.test(colour));

/** The colour of the ground at a height of the page, 0 to 1. */
export function groundAt({ colours }: Ground, height: number): string {
  const at = Math.min(100, Math.max(0, height * 100));
  const next = Math.max(1, STOPS.findIndex((stop) => stop >= at));
  const [a, b] = [toLab(colours[next - 1]), toLab(colours[next])];
  const part = (at - STOPS[next - 1]) / (STOPS[next] - STOPS[next - 1]);
  return toHex(a.map((value, i) => value + (b[i] - value) * part) as Lab);
}
