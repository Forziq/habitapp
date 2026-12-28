// Where every piece of a scene hangs, worked out from its recipe, its seeds and what stands on the page. No drawing here:
// components/scene does that. Four depths: far and middle behind the poster, small and large in front of it, close to you.
import { contrast } from "./accent";
import { toHex, toLab, type Lab } from "./oklab";
import { groundAt, QUIET, READS, type Ground } from "./poster-ground";
import type { Light, Move, Place, SceneDetail, SceneRecipe, Shape } from "./scene";

export type Point = [x: number, y: number];
export type Rect = { l: number; t: number; r: number; b: number };
/** What the pieces hang round, in pixels from the page's top left. */
export type Room = {
  width: number;
  /** The first screen and a half at most. */
  height: number;
  /** The page goes on below that, so the pieces thin out towards it. */
  goesOn: boolean;
  wide: boolean;
  poster: Rect | null;
  title: Rect | null;
  /** Small words, stars, buttons: nothing hangs in front of them. */
  quiet: Rect[];
  /** The words among them, which have to read on what lies behind. */
  words: Rect[];
};

export type Piece = {
  detail: number;
  x: number; y: number;
  /** Its outline round its own middle, before it's turned. */
  points: Point[];
  /** How far it reaches from there, glow included. */
  radius: number;
  size: number;
  turn: number;
  colour: string;
  alpha: number;
  /** How far in front of the poster it hangs. */
  depth: number;
};

/** The same numbers in the same order for the same seed. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
}
type Random = () => number;
const between = (random: Random, a: number, b: number) => a + random() * (b - a);
const pick = <T,>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)];
const radians = (degrees: number) => (degrees / 180) * Math.PI;

type Kind = {
  /** Next to a flake of ash. */
  size: number;
  /** How quickly it goes by. */
  pace: number;
  /** How many of the large and of the close ones it has, next to ash. */
  large: number;
  close: number;
  glows?: true;
  /** Its long side points the way it goes. */
  streak?: true;
};
const KINDS: Record<Shape, Kind> = {
  flake: { size: 1, pace: 1, large: 1, close: 1 },
  shard: { size: 1, pace: 2.5, large: 1, close: 0.7 },
  dust: { size: 0.45, pace: 0.5, large: 0.4, close: 0.4 },
  drop: { size: 1, pace: 12, large: 0.4, close: 0, streak: true },
  snow: { size: 0.7, pace: 1.7, large: 0.9, close: 1 },
  spark: { size: 0.9, pace: 4, large: 0.4, close: 0, glows: true, streak: true },
  ember: { size: 0.6, pace: 2, large: 0.7, close: 0.7, glows: true },
  petal: { size: 1.2, pace: 1.6, large: 1, close: 0.8 },
  leaf: { size: 1.3, pace: 1.8, large: 1, close: 0.7 },
  star: { size: 0.45, pace: 0.4, large: 0, close: 0, glows: true },
  bubble: { size: 1.1, pace: 1.4, large: 1, close: 0.6 },
};
const OWN_SHAPE: Kind = { size: 1.2, pace: 1.5, large: 1, close: 0.8 };
export const kindOf = ({ shape }: Pick<SceneDetail, "shape">): Kind => (typeof shape === "string" ? KINDS[shape] : OWN_SHAPE);
/** How far a glow reaches past the thing itself. */
export const GLOW = 2.4;

const round = (random: Random, corners: number, size: number, long: number, from: number, to: number): Point[] =>
  Array.from({ length: corners }, (_, i) => {
    const [at, r] = [(i / corners) * Math.PI * 2, (size / 2) * between(random, from, to)];
    return [Math.cos(at) * r * long, Math.sin(at) * r];
  });

/** One piece's outline, its long side flat. No two are the same where the thing itself isn't. */
export function outline(shape: SceneDetail["shape"], size: number, random: Random): Point[] {
  if (typeof shape !== "string") {
    const [xs, ys] = [shape.map(([x]) => x), shape.map(([, y]) => y)];
    const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const most = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
    return shape.map(([x, y]) => [((x - cx) / most) * size, ((y - cy) / most) * size]);
  }
  const half = size / 2;
  switch (shape) {
    case "flake": return round(random, 8, size, between(random, 1.1, 2.3), 0.55, 1.1);
    case "shard": return round(random, 3 + Math.floor(random() * 3), size, between(random, 1, 2.2), 0.4, 1.15);
    case "ember": return round(random, 6, size, between(random, 1, 1.5), 0.6, 1.05);
    case "snow": return round(random, 9, size, 1, 0.8, 1.05);
    case "dust": case "bubble": return round(random, 14, size, 1, 1, 1);
    case "drop": {
      const [long, thick] = [size * between(random, 1.6, 2.6), Math.max(0.45, size * 0.1)];
      return [[-long, 0], [long * 0.5, -thick * 0.7], [long * 0.86, -thick], [long, 0], [long * 0.86, thick], [long * 0.5, thick * 0.7]];
    }
    case "spark": {
      const [long, thick] = [size * between(random, 0.7, 1.5), Math.max(0.4, size * 0.09)];
      return [[-long, 0], [0, -thick], [long, 0], [0, thick]];
    }
    case "petal": {
      const long = half * between(random, 1.15, 1.45);
      return [[-long, 0], [-long * 0.4, -half * 0.72], [long * 0.45, -half * 0.86], [long, -half * 0.3], [long * 0.82, 0], [long, half * 0.3], [long * 0.45, half * 0.86], [-long * 0.4, half * 0.72]];
    }
    case "leaf": {
      const [long, thick] = [half * 1.5, half * between(random, 0.55, 0.75)];
      return [[-long, 0], [-long * 0.45, -thick * 0.85], [long * 0.15, -thick], [long * 0.7, -thick * 0.45], [long, 0], [long * 0.7, thick * 0.45], [long * 0.15, thick], [-long * 0.45, thick * 0.85]];
    }
    case "star": return Array.from({ length: 8 }, (_, i) => { const [at, r] = [(i / 8) * Math.PI * 2, i % 2 ? half * 0.34 : half]; return [Math.cos(at) * r, Math.sin(at) * r]; });
  }
}

/** The way a detail goes by, one step long. Blown, it follows its own lean; what falls or rises goes down or up, and only a streak at a slant. */
export function heading({ move, lean, shape }: Pick<SceneDetail, "move" | "lean" | "shape">): Point {
  const along: Point = [Math.cos(radians(lean)), Math.sin(radians(lean))];
  const flat = Math.abs(along[1]) < 0.02;
  if (move === "blow") return flat || along[1] > 0 ? along : [-along[0], -along[1]];
  const down = move === "rise" ? -1 : 1;
  const sideways = flat ? 0 : along[0] * Math.sign(along[1]) * down;
  const slant = kindOf({ shape }).streak ? Math.max(-0.7, Math.min(0.7, sideways)) : sideways * 0.15;
  return [slant, down * Math.sqrt(1 - slant ** 2)];
}

/** One step along the wind: after it the field lies on itself again. As long as the page is high, or as wide when it blows flat. */
export function stepOf(way: Point, { width, height }: Pick<Room, "width" | "height">): Point {
  const [x, y] = way;
  return Math.abs(y) * width >= Math.abs(x) * height * 0.5 ? [(x / Math.abs(y)) * height, Math.sign(y) * height] : [Math.sign(x) * width, (y / Math.abs(x)) * width];
}

export const streams = (move: Move) => move === "blow" || move === "fall" || move === "rise";

/** The light parts of a page swallow pale pieces and its dark parts dark ones: there the other colours take over, a few at a time. */
function shades(detail: SceneDetail, ground: Ground, far: boolean): (height: number, random: Random) => string {
  const own = far ? (detail.far ?? detail.colours) : detail.colours;
  const other = (far ? (detail.farOnDark ?? detail.onDark) : detail.onDark) ?? null;
  const STEPS = 20;
  const table = Array.from({ length: STEPS + 1 }, (_, i) => {
    const page = groundAt(ground, i / STEPS);
    // Without colours of their own, the far ones take on the colour of the air between.
    const shown = far && !detail.far ? own.map((one) => mix(one, page, 0.45)) : own;
    const seen = Math.max(...own.map((one) => contrast(one, page)));
    const lit = toLab(page)[0] < 0.5 ? 0.22 : -0.22;
    return { shown, instead: other ?? own.map((one) => { const [, a, b] = toLab(one); return toHex([toLab(page)[0] + lit, a, b]); }), part: Math.min(1, Math.max(0, (1.7 - seen) / 0.5)) };
  });
  return (height, random) => {
    const { shown, instead, part } = table[Math.round(Math.min(1, Math.max(0, height)) * STEPS)];
    return pick(random, random() < part ? instead : shown);
  };
}
const mix = (a: string, b: string, part: number): string => {
  const [from, to] = [toLab(a), toLab(b)];
  return toHex(from.map((value, i) => value + (to[i] - value) * part) as Lab);
};

function piece(random: Random, index: number, detail: SceneDetail, at: Point, size: number, colour: string, alpha: number, depth: number, way: Point | null): Piece {
  const kind = kindOf(detail);
  const points = outline(detail.shape, size, random);
  const reach = Math.max(...points.map(([x, y]) => Math.hypot(x, y)));
  const lean = radians(detail.lean + between(random, -detail.spread, detail.spread));
  return { detail: index, x: at[0], y: at[1], points, radius: kind.glows ? reach + size * (GLOW / 2 - 0.5) : reach, size, turn: kind.streak && way ? Math.atan2(way[1], way[0]) + radians(between(random, -1, 1) * Math.min(6, detail.spread)) : lean, colour, alpha, depth };
}
/** The size setting: at 0 still a third of the sample's. */
const sizeOf = (detail: SceneDetail) => kindOf(detail).size * (0.35 + 0.65 * detail.size);

const covers = (x: number, y: number, { l, t, r, b }: Rect, pad: number) => x > l - pad && x < r + pad && y > t - pad && y < b + pad;

/** Whether a height and a side of the page belong to where a detail hangs. */
function belongs(where: Place, x: number, y: number, { width, height, poster }: Room): boolean {
  if (where === "top") return y < height * 0.42;
  if (where === "bottom") return y > height * 0.58;
  if (where === "sides") return x < width * 0.2 || x > width * 0.8;
  if (where === "poster") return poster !== null && covers(x, y, poster, Math.min(110, (poster.r - poster.l) * 0.35));
  return true;
}

export type Field = {
  detail: number;
  /** Far ones are softer. */
  far: boolean;
  /** Where its picture lies: larger than the page when it goes by. */
  box: Rect;
  pieces: Piece[];
  /** Goes by: how far until it lies on itself again, and how long that takes. */
  step: Point | null;
  seconds: number;
};
const LAYERS = [{ far: true, density: 80, size: [1, 3], seconds: 95 }, { far: false, density: 17, size: [2.4, 6.5], seconds: 60 }] as const;
/** The page the sample's times were set on. */
const USUAL_HEIGHT = 850;

/** Behind the poster and the words. */
export function behind({ details, seed }: Pick<SceneRecipe, "details" | "seed">, room: Room, ground: Ground): Field[] {
  const random = seeded(seed.behind);
  const { width, height, quiet, title } = room;
  const area = (width * height) / 100_000;
  const over = title ? [...quiet, title] : quiet;
  return details.flatMap((detail, index) => LAYERS.map(({ far, density, size, seconds }): Field => {
    const shade = shades(detail, ground, far);
    const way = streams(detail.move) ? heading(detail) : null;
    const step = way && stepOf(way, room);
    // Seen through a page that goes by, pieces come in from the side the wind blows from, and leave on the other.
    const upright = step !== null && Math.abs(step[1]) === height;
    const [aside, above] = step ? (upright ? [Math.abs(step[0]), 0] : [0, Math.abs(step[1])]) : [0, 0];
    const [across, down] = [width + 2 * aside, height + 2 * above];
    const count = Math.round(area * density * detail.amount * (across / width) * (down / height));
    const pieces: Piece[] = [];
    for (let i = 0; i < count; i++) {
      const [x, y] = [random() * across - aside, random() * down - above];
      if (!step && !belongs(detail.where, x, y, room)) continue;
      const faint = !step && over.some((rect) => covers(x, y, rect, 5));
      const one = piece(random, index, detail, [x, y], between(random, size[0], size[1]) * sizeOf(detail), shade(y / height, random), step ? between(random, 0.35, 0.6) : faint ? 0.18 : between(random, 0.55, 0.9), 0, way);
      pieces.push(one);
      if (step) pieces.push({ ...one, x: x - step[0], y: y - step[1] });
    }
    const box = step ? { l: Math.min(0, -step[0]), t: Math.min(0, -step[1]), r: width + Math.max(0, -step[0]), b: height + Math.max(0, -step[1]) } : { l: 0, t: 0, r: width, b: height };
    const length = step ? Math.hypot(...step) / Math.hypot(1, 0.6) : 0;
    return { detail: index, far, box, pieces, step, seconds: (seconds * length) / USUAL_HEIGHT / kindOf(detail).pace / detail.speed };
  }));
}

/** How far a piece strays from its place at most, by how near it is: the nearer, the more. */
export const STRAY = { small: 4, large: 9, close: 13 } as const;
/** How far the blur of the large ones and of the close ones reaches past them. */
export const SOFT = { large: 6, close: 22 } as const;
export type Front = { /** Small and sharp, together in flocks. */ flocks: { detail: number; pieces: Piece[] }[]; large: Piece[]; close: Piece[] };
const FLOCKS = 5;

/** The poster's faces, on the page. */
export function clearBoxes({ clear }: Pick<SceneRecipe, "clear">, poster: Rect | null): Rect[] {
  if (!poster) return [];
  const [width, height] = [poster.r - poster.l, poster.b - poster.t];
  // A face at the poster's top edge has nothing over its hair either.
  return clear.map(({ x, y, w, h }) => ({ l: poster.l + width * x, t: poster.t + height * y - (y < 0.02 ? 6 : 0), r: poster.l + width * Math.min(1, x + w), b: poster.t + height * Math.min(1, y + h) }));
}

/** In front of the poster's edge and the title, never of a face or anything small, wherever a piece strays to. */
export function inFront(recipe: Pick<SceneRecipe, "details" | "seed" | "clear">, room: Room, ground: Ground): Front {
  const random = seeded(recipe.seed.front);
  const { width, height, wide, goesOn, poster, title, quiet } = room;
  const area = (width * height) / 100_000;
  const faces = clearBoxes(recipe, poster);
  const front: Front = { flocks: [], large: [], close: [] };

  const edge = ({ l, t, r, b }: Rect, spread: number) => (): Point => {
    const [w, h] = [r - l, b - t];
    const [along, off] = [random() * 2 * (w + h), (random() + random() - 1) * spread];
    if (along < w) return [l + along, t + off];
    if (along < w + h) return [r + off, t + along - w];
    if (along < 2 * w + h) return [l + along - w - h, b + off];
    return [l + off, t + along - 2 * w - h];
  };
  const corner = ({ l, t, r, b }: Rect, spread: number) => (): Point => {
    const right = random() < 0.65;
    return [(right ? r : l) + between(random, -spread, spread * 0.5) * (right ? 1 : -0.4), (random() < 0.5 ? t : b) + between(random, -spread, spread) * 0.45];
  };
  const anywhere = (): Point => [random() * width, random() * height];
  /** Round all four sides: what frames the page is what puts you inside it. */
  const rim = (): Point => {
    const [along, off, side] = [random(), between(random, -14, wide ? 46 : 16), random() * (wide ? 4 : 3.2)];
    return side < 1.3 ? [off, along * height] : side < 2.6 ? [width - off, along * height] : side < 3.1 ? [along * width, off] : [along * width, height - off];
  };
  const deep = (x: number, y: number) => poster !== null && covers(x, y, poster, -Math.min(34, (poster.r - poster.l) * 0.13));

  type How = { soft: number; stray: number; alpha: [number, number]; depth: number; onTitle?: boolean; gap?: number };
  const hang = (list: Piece[], index: number, count: number, place: () => Point, size: () => number, { soft, stray, alpha, depth, onTitle = false, gap = 0.9 }: How) => {
    const detail = recipe.details[index];
    const shade = shades(detail, ground, false);
    const way = streams(detail.move) ? heading(detail) : null;
    for (let tries = 0, put = 0; put < count && tries < count * 60; tries++) {
      const [x, y] = place();
      if (!belongs(detail.where, x, y, room)) continue;
      if (goesOn && random() < (y / height - 0.6) * 2.5) continue;
      const one = piece(random, index, detail, [x, y], size() * sizeOf(detail), shade(y / height, random), between(random, ...alpha), depth, way);
      const pad = one.radius + soft + stray;
      if (faces.some((rect) => covers(x, y, rect, pad)) || quiet.some((rect) => covers(x, y, rect, pad + 2)) || (!onTitle && title && covers(x, y, title, pad))) continue;
      // The poster stays the picture: few pieces get further in than its rim.
      if ((deep(x, y) && random() > 0.12) || list.some((other) => Math.hypot(other.x - x, other.y - y) < (other.size + one.size) * gap)) continue;
      list.push(one);
      put++;
    }
  };

  const flocks = flocksFor(recipe.details);
  recipe.details.forEach((detail, index) => {
    const { amount, move } = detail;
    const kind = kindOf(detail);
    const still = move === "still";
    // A book's cover is smaller than a film's poster, and has as many fewer.
    const round = poster ? Math.min(1.2, (poster.r - poster.l + poster.b - poster.t) / (wide ? 850 : 675)) : 0;
    const count = (most: number) => Math.round(most * amount);
    const sharp: How = { soft: 1, stray: still ? 0 : STRAY.small, alpha: [0.85, 1], depth: 7 };
    const blurred: How = { soft: SOFT.large, stray: still ? 0 : STRAY.large, alpha: [0.85, 0.96], depth: 20 };
    const small: Piece[] = [];
    if (poster) hang(small, index, count((wide ? 90 : 68) * round), edge(poster, 36), () => between(random, 1.8, 7.5), sharp);
    if (title) hang(small, index, count(wide ? 26 : 18), corner(title, wide ? 90 : 60), () => between(random, 1.8, 5.5), { ...sharp, onTitle: true });
    hang(small, index, count(area * 8), anywhere, () => between(random, 2.4, 9), sharp);
    if (poster) hang(front.large, index, count((wide ? 12 : 8) * round * kind.large), edge(poster, 30), () => between(random, 12, wide ? 27 : 21), blurred);
    hang(front.large, index, count(area * 1.6 * kind.large), anywhere, () => between(random, 10, wide ? 30 : 23), blurred);
    const most = wide ? 14 : 9;
    if (kind.close > 0) hang(front.close, index, Math.round(Math.max(3 / recipe.details.length, most * amount * kind.close)), rim, () => between(random, wide ? 46 : 32, wide ? 100 : 64), { soft: SOFT.close, stray: still ? 0 : STRAY.close, alpha: [0.62, 0.82], depth: 60, gap: 0.8 });
    for (let flock = 0; flock < flocks[index]; flock++) front.flocks.push({ detail: index, pieces: small.filter((_, i) => i % flocks[index] === flock) });
  });
  return front;
}

/** Small ones float in five flocks, so a hundred of them cost five movements. Each detail has one, and the fullest the rest. */
function flocksFor(details: SceneDetail[]): number[] {
  const share = details.map(() => 1);
  for (let left = FLOCKS - details.length; left > 0 && details.length > 0; left--) {
    const next = details.map(({ amount }, i) => amount / share[i]);
    share[next.indexOf(Math.max(...next))]++;
  }
  return share;
}

/** Pieces that would touch something small now, after the page changed under them. */
export const inTheWay = ({ x, y, radius }: Piece, quiet: Rect[], room: number): boolean => quiet.some((rect) => covers(x, y, rect, radius + room));

/** Out and back to where it was, so it never jumps and the still picture is where it starts. Never further than `reach`. */
export function sway(move: Move, reach: number, turn: number, random: Random): { transform: string }[] {
  if (move === "still") return [];
  const spin = turn * (random() < 0.5 ? -1 : 1);
  const [first, second] = [between(random, 0, Math.PI * 2), between(random, 1.8, 2.6)];
  const at = (x: number, y: number) => `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  if (move === "fall" || move === "rise") {
    // A piece crossing the whole page would pass over words, so it's pulled that way and floats back.
    const down = move === "fall" ? 1 : -1;
    const side = Math.cos(first) * 0.3;
    return [{ transform: "none" }, { transform: `${at(side * reach, down * 0.95 * reach)} rotate(${spin}deg)` }, { transform: `${at(-side * reach, down * 0.4 * reach)} rotate(${-spin * 0.5}deg)` }, { transform: "none" }];
  }
  return [
    { transform: "none" },
    { transform: `${at(Math.cos(first) * reach, Math.sin(first) * reach)} rotate(${spin}deg)` },
    { transform: `${at(Math.cos(first + second) * reach * 0.8, Math.sin(first + second) * reach * 0.8)} rotate(${-spin * 0.7}deg)` },
    { transform: "none" },
  ];
}

const TOWARDS: Record<Light, Point> = { "top-left": [-0.55, -1], top: [0, -1.1], "top-right": [0.55, -1], left: [-1, -0.35], right: [1, -0.35], "bottom-left": [-0.7, 0.8], bottom: [0, 1], "bottom-right": [0.7, 0.8] };
/** Where the light is, seen from a piece. Its shadow falls the other way. */
export const lightFrom = (light: Light): Point => TOWARDS[light];

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const hexOf = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
export const hazeColour = ({ tone, colour }: SceneRecipe["haze"][number]) => colour ?? (tone === "light" ? "#ffffff" : "#000000");

/** Haze is thinned where small words on it wouldn't read, and only there. */
export function fitHaze(haze: SceneRecipe["haze"], { width, height, words }: Pick<Room, "width" | "height" | "words">, ground: Ground): SceneRecipe["haze"] {
  const places = words.flatMap(({ l, t, r, b }) => [[l, t], [r, t], [l, b], [r, b], [(l + r) / 2, (t + b) / 2]]).map(([x, y]) => [x / width, y / height]).filter(([, y]) => y <= 1);
  const fitted = haze.map((patch) => ({ ...patch }));
  const thickness = (patch: SceneRecipe["haze"][number], x: number, y: number) => patch.strength * Math.max(0, 1 - Math.hypot((x - patch.x) / patch.w, (y - patch.y) / patch.h));
  const quiet = QUIET[ground.side];
  for (const [x, y] of places) {
    const bare = channels(groundAt(ground, y));
    const laid = () => hexOf(fitted.reduce((page, patch) => channels(hazeColour(patch)).map((value, i) => page[i] + (value - page[i]) * thickness(patch, x, y)), bare));
    for (let round = 0; round < 24 && contrast(laid(), quiet) < READS - 0.05; round++) {
      // Those that bring the page nearer to the words.
      for (const patch of fitted) if (thickness(patch, x, y) > 0 && contrast(hazeColour(patch), quiet) < contrast(hexOf(bare), quiet)) patch.strength *= 0.85;
    }
  }
  return fitted;
}
