// What hangs in the air round a title's poster, as a recipe: data only, never code or markup. The same recipe and the same
// seeds give the same picture. Where the pieces go is in scene-pieces.ts, and components/scene draws them.
import { z } from "zod";
import { contrast } from "./accent";
import { toHex, toLab } from "./oklab";
import { groundAt, QUIET, READS, type Ground } from "./poster-ground";

export const SHAPES = ["flake", "dust", "drop", "snow", "spark", "ember", "petal", "leaf", "star", "bubble", "shard"] as const;
export const MOVES = ["still", "sway", "blow", "fall", "rise"] as const;
export const PLACES = ["all-around", "poster", "top", "bottom", "sides"] as const;
export const LIGHTS = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"] as const;
export type Shape = (typeof SHAPES)[number];
export type Move = (typeof MOVES)[number];
export type Place = (typeof PLACES)[number];
export type Light = (typeof LIGHTS)[number];

const part = z.number().min(0).max(1);
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Write a colour as #rrggbb.");
const colours = z.array(colour).min(1).max(5);
const what = z.string().trim().max(60);
const seed = z.number().int().min(1).max(2_147_483_646);
const point = z.array(part).length(2);

const detail = z.strictObject({
  what: what.describe("What it is, in a word or two: ash."),
  shape: z.union([z.enum(SHAPES), z.array(point).min(3).max(12)], `A shape is one of ${SHAPES.join(", ")}, or 3 to 12 points of [x, y] from 0 to 1.`).describe("One of the app's shapes, or an outline of its own: 3 to 12 points [x, y] from 0 to 1."),
  colours: colours.describe("Its own colours, from the poster."),
  onDark: colours.optional().describe("Used where the page is too dark (or too alike) for the first ones to be seen."),
  far: colours.optional().describe("Those far behind: hazier, nearer to the page's own colour."),
  farOnDark: colours.optional().describe("The far ones where the page is too dark for them."),
  rim: z.boolean().default(false).describe("Lit on the side of the light. Sparks, embers and stars glow instead."),
  amount: part.describe("1 is a storm all around, and the most there is. A calm poster gets 0.1 to 0.3."),
  size: part.describe("1 is large flakes, 0.2 fine dust."),
  lean: z.number().min(-180).max(180).default(0).describe("Which way its long side points, in degrees clockwise from flat. What blows goes along it."),
  spread: z.number().min(0).max(180).default(180).describe("How far they differ from that."),
  where: z.enum(PLACES).default("all-around"),
  move: z.enum(MOVES).describe("still. sway: each floats in its place. blow: those behind stream past on the wind. fall: rain, snow, petals. rise: sparks, embers, bubbles."),
  speed: z.number().min(0.2).max(2).default(1),
});

export const sceneRecipe = z.strictObject({
  version: z.literal(1).default(1),
  seed: z.strictObject({ behind: seed, front: seed }).default({ behind: 11, front: 29 }).describe("Other numbers give another picture of the same thing."),
  light: z.enum(LIGHTS).describe("Where the light comes from in the poster. Rims and shadows follow it."),
  clear: z.array(z.strictObject({ what: what.default("face"), x: part, y: part, w: part, h: part })).max(3).default([]).describe("Boxes on the poster nothing hangs in front of, as parts of its width and height from the top left: every face."),
  haze: z
    .array(z.strictObject({
      tone: z.enum(["light", "dark"]),
      colour: colour.optional().describe("For a glow with a colour, such as fire."),
      strength: z.number().min(0).max(0.5),
      x: part,
      y: part,
      w: z.number().min(0.02).max(1.5),
      h: z.number().min(0.02).max(1.5),
    }))
    .max(6)
    .default([])
    .describe("Soft patches of cloud, smoke or glow on the page: x and y are the middle, w and h how far it reaches, as parts of the page."),
  backdrop: z
    .array(z.strictObject({
      what: what.default("hills"),
      points: z.array(point).min(3).max(24).describe("Its outline [x, y] on the page, 0 to 1 from the top left."),
      curved: z.boolean().default(true).describe("true for hills and waves, false for a skyline or rays."),
      colour,
      strength: part.describe("0.2 is a hint, 0.6 plain."),
    }))
    .max(4)
    .default([])
    .describe("Plain shapes far behind: hills, a skyline, rays, waves, a road."),
  details: z.array(detail).max(3).default([]).describe("Up to three kinds of small things in the air."),
});
export type SceneRecipe = z.output<typeof sceneRecipe>;
export type SceneDetail = SceneRecipe["details"][number];

/** From here on something small can be told from the page. */
const SEEN = 1.2;
const HEIGHTS = Array.from({ length: 21 }, (_, i) => i / 20);
/** How far down the page each place reaches. */
const REACH: Record<Place, [from: number, to: number]> = { "all-around": [0, 1], poster: [0, 0.6], top: [0, 0.45], bottom: [0.55, 1], sides: [0, 1] };

/** What is wrong with a recipe on this page: colours nobody would see. */
export function unseen(recipe: SceneRecipe, ground: Ground): string[] {
  return recipe.details.flatMap(({ what: name, colours: own, onDark = [], where }) => {
    const [from, to] = REACH[where];
    const pages = HEIGHTS.filter((at) => at >= from && at <= to).map((at) => groundAt(ground, at));
    return [...own, ...onDark].filter((one) => pages.every((page) => contrast(one, page) < SEEN)).map((one) => `${one} (${name}) can't be seen on this page, which goes from ${pages[0]} to ${pages.at(-1)} there.`);
  });
}

/** The same hue, moved away from the words until they read on it. */
function readable(hex: string, { side }: Ground): string {
  const [lightness, a, b] = toLab(hex);
  const step = side === "dark" ? -0.01 : 0.01;
  let next = hex;
  for (let at = lightness; at >= 0 && at <= 1 && contrast(next, QUIET[side]) < READS; at += step) next = toHex([at, a, b]);
  return next;
}

/** A recipe as this page can show it, and what was changed for that. */
export function fitScene(recipe: SceneRecipe, ground: Ground): { scene: SceneRecipe; leftOut: string[] } {
  const leftOut: string[] = [];
  const total = recipe.details.reduce((sum, { amount }) => sum + amount, 0);
  if (total > 1) leftOut.push("The amounts add up to more than 1, so each has its share of that.");
  const backdrop = recipe.backdrop.map((shape) => {
    const fitted = readable(shape.colour, ground);
    if (fitted !== shape.colour) leftOut.push(`${shape.what}: ${shape.colour} became ${fitted}, so words read on it.`);
    return { ...shape, colour: fitted };
  });
  return { scene: { ...recipe, backdrop, details: recipe.details.map((one) => ({ ...one, amount: one.amount / Math.max(1, total) })) }, leftOut };
}
