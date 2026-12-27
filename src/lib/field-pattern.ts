// The neural field's pattern: dots spread out over a box, each joined to its near neighbours by a soft curve.
export type Point = [x: number, y: number];
/** Two dots by their place in the list. bend: how far the curve's handle is from halfway, as a part of its length, to the left. */
export type Thread = { a: number; b: number; bend: number };
export type Pattern = { nodes: Point[]; threads: Thread[] };
export type Box = { width: number; height: number };

/** The same numbers for the same seed (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A seed from words, such as a page's address. */
export function seedOf(text: string): number {
  let hash = 2_166_136_261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16_777_619);
  return hash >>> 0;
}

const between = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

/** Kept free all around, and how wide the band is where the first four go, one on each side. */
const MARGIN = 0.03;
const BAND = 0.1;
const TRIES = 40;

/** How far apart dots are at least, for this many in the box. */
export const leastGap = ({ width, height }: Box, count: number): number => 0.62 * Math.sqrt((width * height) / count);

function spread(random: () => number, count: number, box: Box): Point[] {
  const { width, height } = box;
  const inside = (part: number, size: number) => size * (MARGIN + part * (1 - 2 * MARGIN));
  const anywhere = (): Point => [inside(random(), width), inside(random(), height)];
  // Near an edge: left, right, top, bottom.
  const near = (side: number): Point => {
    const [x, y] = [random(), random()];
    if (side < 2) return [inside(side === 0 ? x * BAND : 1 - x * BAND, width), inside(y, height)];
    return [inside(x, width), inside(side === 2 ? y * BAND : 1 - y * BAND, height)];
  };
  const nodes: Point[] = [];
  let gap = leastGap(box, count) * 1.3;
  while (nodes.length < count) {
    const side = nodes.length;
    let placed = false;
    for (let tries = 0; tries < TRIES && !placed; tries++) {
      const at = side < 4 ? near(side) : anywhere();
      if (nodes.every((node) => between(node, at) >= gap)) {
        nodes.push(at);
        placed = true;
      }
    }
    // No room left at this distance: a little closer, never under the least.
    if (!placed) gap = Math.max(leastGap(box, count), gap * 0.96);
    if (!placed && gap === leastGap(box, count) && !roomFor(nodes, gap, box)) return spread(random, count, box);
  }
  return nodes;
}

/** Whether any spot of a coarse grid is far enough from every dot. */
function roomFor(nodes: Point[], gap: number, { width, height }: Box): boolean {
  for (let x = 1; x < 24; x++) for (let y = 1; y < 24; y++) if (nodes.every((node) => between(node, [(x / 24) * width, (y / 24) * height]) >= gap)) return true;
  return false;
}

/** Near neighbours: two dots are joined when no other is in the circle between them. That joins them all, and no two threads cross. */
function join(nodes: Point[], random: () => number): Thread[] {
  const threads: Thread[] = [];
  for (let a = 0; a < nodes.length; a++) {
    for (let b = a + 1; b < nodes.length; b++) {
      const middle: Point = [(nodes[a][0] + nodes[b][0]) / 2, (nodes[a][1] + nodes[b][1]) / 2];
      const reach = between(nodes[a], nodes[b]) / 2;
      if (nodes.some((node, i) => i !== a && i !== b && between(node, middle) < reach)) continue;
      threads.push({ a, b, bend: (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.09) });
    }
  }
  return thinned(nodes, threads);
}

/** Threads for each dot, at most: more would be a mesh. */
const MOST = 1.6;

/** Without its longest threads, as long as every dot stays joined to the rest. */
function thinned(nodes: Point[], threads: Thread[]): Thread[] {
  const length = ({ a, b }: Thread) => between(nodes[a], nodes[b]);
  let kept = threads;
  for (const thread of [...threads].sort((one, other) => length(other) - length(one))) {
    if (kept.length <= nodes.length * MOST) break;
    const without = kept.filter((one) => one !== thread);
    if (allJoined(nodes.length, without)) kept = without;
  }
  return kept;
}

function allJoined(count: number, threads: Thread[]): boolean {
  const reached = new Set([0]);
  // A set takes in what is added while it's gone through.
  for (const node of reached) for (const { a, b } of threads) if (a === node || b === node) reached.add(a === node ? b : a);
  return reached.size === count;
}

export function fieldPattern(seed: number, count: number, box: Box): Pattern {
  const random = seeded(seed);
  const nodes = spread(random, count, box);
  return { nodes, threads: join(nodes, random) };
}

/** The same pattern with its dots in the order of the ones that are there, each taking the nearest that's free, so none crosses the whole screen. */
export function inPlaceOf(from: Point[], { nodes, threads }: Pattern): Pattern {
  const free = new Set(nodes.keys());
  const order = from.map((point) => {
    let nearest = -1;
    for (const i of free) if (nearest === -1 || between(point, nodes[i]) < between(point, nodes[nearest])) nearest = i;
    free.delete(nearest);
    return nearest;
  });
  const placeOf = new Map(order.map((old, place) => [old, place]));
  return { nodes: order.map((old) => nodes[old]), threads: threads.map(({ a, b, bend }) => ({ a: placeOf.get(a)!, b: placeOf.get(b)!, bend })) };
}

const short = (value: number) => Math.round(value * 10) / 10;

/** The threads as one path, from dot to dot wherever those are now. */
export function threadPath(nodes: Point[], threads: Thread[]): string {
  let path = "";
  for (const { a, b, bend } of threads) {
    const [[ax, ay], [bx, by]] = [nodes[a], nodes[b]];
    path += `M${short(ax)} ${short(ay)}Q${short((ax + bx) / 2 + (by - ay) * bend)} ${short((ay + by) / 2 - (bx - ax) * bend)} ${short(bx)} ${short(by)}`;
  }
  return path;
}

/** A path drawn by hand from dot to dot, as threads that can move with them. */
export function readThreads(path: string, nodes: Point[]): Thread[] {
  const at = (x: number, y: number) => nodes.findIndex((node) => node[0] === x && node[1] === y);
  return [...path.matchAll(/M([\d.-]+) ([\d.-]+)Q([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+)/g)].map((found) => {
    const [ax, ay, cx, cy, bx, by] = found.slice(1).map(Number);
    const [dx, dy] = [bx - ax, by - ay];
    // How far the handle is to the left of halfway, over the squared length.
    return { a: at(ax, ay), b: at(bx, by), bend: ((cx - (ax + bx) / 2) * dy - (cy - (ay + by) / 2) * dx) / (dx * dx + dy * dy) };
  });
}
