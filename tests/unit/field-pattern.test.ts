import { describe, expect, it } from "vitest";
import { fieldPattern, inPlaceOf, leastGap, readThreads, seedOf, threadPath, type Point } from "@/lib/field-pattern";

const PHONE = { width: 482, height: 954 };
const DESKTOP = { width: 1440, height: 1040 };
const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 13);
const apart = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

describe.each([["phone", 13, PHONE], ["desktop", 17, DESKTOP]] as const)("a pattern on the %s", (_, count, box) => {
  const all = SEEDS.map((seed) => fieldPattern(seed, count, box));

  it("is spread out inside the box, with a dot near every side", () => {
    for (const { nodes } of all) {
      expect(nodes).toHaveLength(count);
      for (const [x, y] of nodes) expect(x > 0 && x < box.width && y > 0 && y < box.height).toBe(true);
      const gaps = nodes.flatMap((a, i) => nodes.slice(i + 1).map((b) => apart(a, b)));
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(leastGap(box, count) - 1e-9);
      expect(Math.min(...nodes.map(([x]) => x))).toBeLessThan(box.width * 0.15);
      expect(Math.max(...nodes.map(([x]) => x))).toBeGreaterThan(box.width * 0.85);
      expect(Math.min(...nodes.map(([, y]) => y))).toBeLessThan(box.height * 0.15);
      expect(Math.max(...nodes.map(([, y]) => y))).toBeGreaterThan(box.height * 0.85);
    }
  });

  it("joins every dot, with about as many threads as the one drawn by hand", () => {
    for (const { nodes, threads } of all) {
      expect(threads.length).toBeGreaterThanOrEqual(count - 1);
      expect(threads.length).toBeLessThanOrEqual(Math.floor(count * 1.6));
      const reached = new Set([0]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const { a, b } of threads) {
          if (reached.has(a) === reached.has(b)) continue;
          reached.add(a).add(b);
          grew = true;
        }
      }
      expect(reached.size).toBe(nodes.length);
    }
  });

  it("is the same for the same seed, and another for the next", () => {
    expect(fieldPattern(5, count, box)).toEqual(fieldPattern(5, count, box));
    expect(fieldPattern(6, count, box)).not.toEqual(fieldPattern(5, count, box));
  });
});

describe("moving from one pattern to the next", () => {
  it("keeps the pattern, in the order of the dots that are there", () => {
    const [from, to] = [fieldPattern(1, 17, DESKTOP), fieldPattern(2, 17, DESKTOP)];
    const placed = inPlaceOf(from.nodes, to);
    expect([...placed.nodes].sort()).toEqual([...to.nodes].sort());
    const ends = ({ nodes, threads }: typeof to) => threads.map(({ a, b }) => [nodes[a], nodes[b]].map(String).join(" to "));
    expect(ends(placed)).toEqual(ends(to));
    const way = (nodes: Point[]) => nodes.reduce((sum, node, i) => sum + apart(from.nodes[i], node), 0);
    expect(way(placed.nodes)).toBeLessThan(way(to.nodes));
  });
  it("draws threads from dot to dot, also the ones drawn by hand", () => {
    const nodes: Point[] = [[70, 110], [250, 70], [410, 150]];
    const drawn = "M70 110Q160 60 250 70M250 70Q350 90 410 150";
    const threads = readThreads(drawn, nodes);
    expect(threads.map(({ a, b }) => [a, b])).toEqual([[0, 1], [1, 2]]);
    const path = threadPath(nodes, threads);
    expect(path.startsWith("M70 110Q")).toBe(true);
    expect(path).toContain(" 250 70M250 70Q");
    // Their ends follow a dot that moved.
    expect(threadPath([[0, 0], nodes[1], nodes[2]], threads).startsWith("M0 0Q")).toBe(true);
  });
  it("has a seed for each page", () => {
    expect(seedOf("shots /habits")).toBe(seedOf("shots /habits"));
    expect(seedOf("shots /habits")).not.toBe(seedOf("shots /tasks"));
  });
});
