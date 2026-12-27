// The bottles: every shape stands on the same line (y = 142) in a box of 100 by 158. Its body, its cap, where the label
// goes, and the lines cut in the glass. A look (perfumes.ts) gives it the real bottle's colours.
import { isVault, type NotesByPhase, type OriginalBottle, type PerfumeLook, type ShapeName } from "./perfumes";

export const FOOT = 142;
type Shape = {
  name: string;
  /** For Claude, to pick by. */
  about: string;
  /** Where the glass starts. */
  top: number;
  body: string;
  cap: string[];
  lines?: string;
  label: readonly [x: number, y: number, width: number, height: number];
  /** Where stripes go when the look has them, from the first one down to the last. Otherwise all over the glass. */
  stripes?: readonly [from: number, to: number];
};

export const box = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1-${r} ${r}h-${w - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${h - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}Z`;

export const SHAPES: Record<ShapeName, Shape> = {
  column: { name: "Column", about: "round tube, tall cap as wide as the glass", top: 52, body: box(23, 52, 54, 90, 5), cap: [box(33, 14, 34, 33, 3), box(36, 46, 28, 6, 1)], lines: "M33 25h34M33 36h34", label: [31, 72, 38, 26] },
  square: { name: "Square", about: "wide square block, small cap", top: 64, body: box(11, 64, 78, 78, 3), cap: [box(36, 28, 28, 31, 2), box(39, 58, 22, 6, 1)], label: [30, 80, 40, 30] },
  slab: { name: "Tall slab", about: "tall flat rectangle, small cap", top: 48, body: box(18, 48, 64, 94, 5), cap: [box(36, 16, 28, 27, 2), box(39, 42, 22, 6, 1)], label: [28, 66, 44, 34] },
  sample: { name: "Small slab", about: "small narrow rectangle with a thin cap", top: 62, body: box(26, 62, 48, 80, 2), cap: [box(42, 28, 16, 30, 1), box(40, 57, 20, 5, 1)], label: [32, 74, 36, 54] },
  stopper: { name: "Flat stopper", about: "rectangle with a neck and a flat stopper", top: 66, body: "M37 50h26v9c0 5 11 5 11 12v68a3 3 0 0 1-3 3H29a3 3 0 0 1-3-3V71c0-7 11-7 11-12Z", cap: [box(26, 30, 48, 8, 1), "M35 38h30l-2 12H37Z"], label: [32, 78, 36, 34] },
  facet: { name: "Cut corners", about: "wide block with its corners cut off, wide cap", top: 60, body: "M25 60h50l13 11v61l-8 10H20l-8-10V71Z", cap: [box(28, 18, 44, 30, 2), box(33, 48, 34, 12, 1)], lines: "M12 71l12 3v60l-4 8M88 71l-12 3v60l4 8M24 74h52M24 134h52", label: [28, 79, 44, 48] },
  shoulder: { name: "Round shoulders", about: "rounded shoulders rising to a narrow neck, tapered cap", top: 50, body: "M42 50h16c0 12 29 9 29 24v63a5 5 0 0 1-5 5H18a5 5 0 0 1-5-5V74c0-15 29-12 29-24Z", cap: ["M41 12h18l5 33-6 5H42l-6-5Z"], label: [30, 100, 40, 24] },
  grenade: { name: "Grenade", about: "round like a hand grenade, with a band and cut squares", top: 56, body: "M31 56h38l8 9v48c0 13-6 23-14 29H37c-8-6-14-16-14-29V65Z", cap: [box(41, 18, 18, 15, 2), box(33, 33, 34, 12, 2), box(30, 44, 40, 12, 2)], lines: "M23 78h54M23 108h54M23 126c10 3 44 3 54 0M41 57v21M59 57v21M41 108v32M59 108v32", label: [22, 81, 56, 24] },
  cut: { name: "Cut glass", about: "wide block of crystal cut in diamonds", top: 66, body: box(17, 66, 66, 76, 5), cap: ["M34 34l6-10h20l6 10v24H34Z", box(38, 58, 24, 8, 1)], lines: "M17 84l18-18M17 104l38-38M17 124l58-58M20 141l63-63M40 142l43-43M60 142l23-23M83 84 65 66M83 104 45 66M83 124 25 66M80 141 17 78M60 142 17 99M40 142l-23-23", label: [35, 96, 30, 24] },
  relief: { name: "Square with a seal", about: "square block with a round seal pressed in the glass", top: 62, body: box(15, 62, 70, 80, 4), cap: [box(35, 26, 30, 31, 3), box(39, 56, 22, 6, 1)], lines: "M50 74a21 21 0 1 1 0 42 21 21 0 0 1 0-42ZM50 80a15 15 0 1 1 0 30 15 15 0 0 1 0-30Z", label: [36, 122, 28, 12] },
  orb: { name: "Orb", about: "round ball", top: 58, body: "M44 58h12c20 3 34 21 34 43 0 18-9 32-22 41H32c-13-9-22-23-22-41 0-22 14-40 34-43Z", cap: [box(37, 24, 26, 28, 9), box(42, 51, 16, 7, 1)], label: [33, 88, 34, 26] },
  cylinder: { name: "Cylinder", about: "slim round tube with rounded ends", top: 50, body: box(29, 50, 42, 92, 9), cap: [box(34, 18, 32, 28, 5), box(39, 45, 22, 6, 1)], label: [33, 72, 34, 40] },
  drop: { name: "Drop", about: "a teardrop, wide at the foot", top: 48, body: "M50 48c11 21 36 35 36 60 0 15-8 27-20 34H34c-12-7-20-19-20-34 0-25 25-39 36-60Z", cap: ["M50 14c6 7 9 13 9 19 0 8-4 13-9 13s-9-5-9-13c0-6 3-12 9-19Z"], label: [34, 96, 32, 22] },
  arch: { name: "Arch", about: "flat at the foot, a half circle on top", top: 54, body: "M17 87a33 33 0 0 1 66 0v51a4 4 0 0 1-4 4H21a4 4 0 0 1-4-4Z", cap: [box(37, 20, 26, 28, 3), box(41, 47, 18, 8, 1)], lines: "M25 88a25 25 0 0 1 50 0v46H25Z", label: [33, 90, 34, 28] },
  waist: { name: "Waist", about: "narrow in the middle like a body", top: 52, body: "M35 52h30c11 7 13 17 7 28-4 8-3 14 2 22 7 13 5 28-3 40H29c-8-12-10-27-3-40 5-8 6-14 2-22-6-11-4-21 7-28Z", cap: [box(38, 24, 24, 22, 2), box(34, 45, 32, 7, 2)], label: [36, 106, 28, 20] },
  taper: { name: "Taper", about: "narrow on top, wide at the foot", top: 54, body: "M35 54h30a3 3 0 0 1 3 2l17 82a3 3 0 0 1-3 4H18a3 3 0 0 1-3-4l17-82a3 3 0 0 1 3-2Z", cap: ["M37 20h26l3 28H34Z", box(40, 47, 20, 7, 1)], label: [33, 92, 34, 26] },
  bar: { name: "Bar", about: "tall sharp-edged bar with bevelled sides, very small cap", top: 44, body: box(20, 44, 60, 98, 2), cap: [box(41, 26, 18, 18, 1)], lines: "M20 44l8 8v82l-8 8M80 44l-8 8v82l8 8M28 52h44M28 134h44", label: [32, 74, 36, 36] },
  bubble: { name: "Bubble", about: "soft, rounded square of thick glass, with a ball for a cap on a neck of coiled rings", top: 59, body: "M35 59h30c15 1 23 7 23 20v46c0 12-5 17-17 17H29c-12 0-17-5-17-17V79c0-13 8-19 23-20Z", cap: ["M50 11a17 17 0 1 1 0 34 17 17 0 0 1 0-34Z", box(34, 41, 32, 6, 3), box(32.5, 46, 35, 6, 3), box(34, 51, 32, 6, 3), box(36, 56, 28, 4, 1)], lines: "M36 66h28c11 1 17 5 17 14v32c0 11-5 15-15 15H34c-10 0-15-4-15-15V80c0-9 6-13 17-14Z", label: [30, 80, 40, 28] },
  torso: { name: "Torso", about: "a body without head or arms: broad shoulders, narrow waist, hips. Often striped", top: 48, body: "M42 48h16c1 5 5 7 12 8 9 1 16 4 16 11 0 8-5 15-8 24-2 7-2 11 0 17 3 9 4 20 1 30-1 3-3 4-6 4H27c-3 0-5-1-6-4-3-10-2-21 1-30 2-6 2-10 0-17-3-9-8-16-8-24 0-7 7-10 16-11 7-1 11-3 12-8Z", cap: [box(43, 14, 14, 15, 2), box(40, 28, 20, 6, 2), box(42, 33, 16, 11, 2), box(39, 43, 22, 6, 2)], lines: "M50 60c-1 10-1 20 0 32M34 76c5 5 11 5 16 1 5 4 11 4 16-1M24 110c8 6 16 9 21 20M76 110c-8 6-16 9-21 20", label: [36, 98, 28, 18], stripes: [64, 104] },
  bolt: { name: "Lightning bolt", about: "a zigzag flash of lightning balanced on a thin flat foot, with a wide slanted cap", top: 36, body: "M29 36h44L62 66h11L43 142H22l7-50H15Z", cap: ["M33 10h49l-8 25H28Z", box(32, 138, 36, 4, 1)], lines: "M41 36 29 92M40 92l-8 46M40 92h-11", label: [40, 46, 20, 12] },
};

/** A look with what only Essence Vault's own bottles have: a second frame, and the line's name under the number. */
export type BottleLook = Omit<PerfumeLook, "label"> & { label: (NonNullable<PerfumeLook["label"]> & { double?: boolean; small?: string }) | null };

/** Clear glass, for a bottle that is shown with its notes inside. */
export const PLAIN: BottleLook = { glass: ["#dfe5ee", "#c5cedb"], see: 1, cut: null, liquid: "#e0b978", cap: ["#1a1f2b", "#59637a"], label: null };

/** Essence Vault's two bottles: a white label for the usual line, a black one with a double frame for Intense. */
export function vaultLook(number: string | null, intense: boolean): BottleLook {
  const label = intense ? { fill: "#17171a", ink: "#f4f2ec", double: true, small: "INTENSE" } : { fill: "#fbfbf9", ink: "#2b2b2b" };
  return { glass: ["#eef0ea", "#dcdccb"], see: 0.9, cut: null, liquid: intense ? "#cfc06a" : "#d9d38c", cap: ["#5d5648", "#b9b09c"], label: { frame: true, band: false, mark: number, ...label } };
}

/** The tester in front of one he has only tried. */
export const VIAL = { body: box(74, 104, 14, 38, 4), cap: box(77, 88, 8, 13, 1.5), liquid: box(75.5, 114, 11, 26, 2.8) };

/** All that is needed to draw one. look: null until Claude has coloured it. */
export type BottleData = { shape: ShapeName; look: BottleLook | null; notes: NotesByPhase };

type Drawable = { house: string; number: string | null; intense: boolean; shape: ShapeName | null; look: PerfumeLook | null; notes: NotesByPhase };
/** Before anyone has said what its bottle looks like. */
const USUAL_SHAPE: ShapeName = "cylinder";

export function bottleOf({ house, number, intense, shape, look, notes }: Drawable): BottleData {
  return isVault(house) ? { shape: "sample", look: vaultLook(number, intense), notes } : { shape: shape ?? USUAL_SHAPE, look, notes };
}

/** The original that stands small beside an Essence Vault bottle: his own if it's on his shelves, else as Claude described it, else in the colours of the notes. */
export function besideOf(version: Drawable & { originalId: number | null; originalBottle: OriginalBottle | null }, all: (Drawable & { id: number })[]): BottleData | null {
  if (!isVault(version.house)) return null;
  const original = all.find(({ id }) => id === version.originalId);
  if (original?.look || (original && !version.originalBottle)) return bottleOf(original);
  return { shape: version.originalBottle?.shape ?? "slab", look: version.originalBottle?.look ?? null, notes: original?.notes ?? version.notes };
}
