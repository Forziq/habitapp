import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/accent";
import { groundAt, groundOf, QUIET } from "@/lib/poster-ground";
import { fitScene, MOVES, PLACES, sceneRecipe, SHAPES, unseen, type SceneRecipe } from "@/lib/scene";
import { CALM_NIGHT, SCENE_GUIDE, STORM } from "@/lib/scene-guide";
import { behind, clearBoxes, fitHaze, inFront, inTheWay, seeded, SOFT, STRAY, sway, type Field, type Room } from "@/lib/scene-pieces";

const GROUND = groundOf(["#a9adaf", "#a9adaf", "#a3a7aa", "#acb0b3", "#808487", "#4f5354", "#080808"]);
const DETAIL = { what: "ash", shape: "flake", colours: ["#0d0e10", "#222527"], onDark: ["#4a4f53"], amount: 1, size: 1, move: "blow", lean: -54, spread: 26 } as const;
const recipe = (over: object = {}, detail: object = {}): SceneRecipe => sceneRecipe.parse({ light: "top-left", clear: [{ x: 0.36, y: 0, w: 0.28, h: 0.27 }], details: [{ ...DETAIL, ...detail }], ...over });

const PHONE: Room = {
  width: 402, height: 1000, goesOn: false, wide: false,
  poster: { l: 92, t: 72, r: 309, b: 397 }, title: { l: 24, t: 450, r: 290, b: 510 },
  quiet: [{ l: 24, t: 20, r: 110, b: 64 }, { l: 290, t: 20, r: 386, b: 64 }, { l: 24, t: 424, r: 200, b: 440 }, { l: 24, t: 526, r: 150, b: 546 }, { l: 24, t: 560, r: 386, b: 612 }],
  words: [{ l: 24, t: 424, r: 200, b: 440 }, { l: 24, t: 526, r: 150, b: 546 }],
};
const DESKTOP: Room = { ...PHONE, width: 1280, height: 860, wide: true, poster: { l: 288, t: 92, r: 588, b: 542 }, title: { l: 644, t: 230, r: 1010, b: 320 }, quiet: [{ l: 644, t: 200, r: 800, b: 216 }, { l: 644, t: 330, r: 760, b: 350 }, { l: 644, t: 370, r: 1204, b: 420 }], words: [{ l: 644, t: 200, r: 800, b: 216 }] };
const OWN_SHAPE = [[0, 0.5], [0.5, 0], [1, 0.5], [0.5, 1]];

describe("a recipe", () => {
  it("fills in what's left out, and keeps to its limits", () => {
    expect(sceneRecipe.parse({ light: "top" })).toEqual({ version: 1, seed: { behind: 11, front: 29 }, light: "top", clear: [], haze: [], backdrop: [], details: [] });
    const refused = (over: object) => expect(sceneRecipe.safeParse({ light: "top", ...over }).success).toBe(false);
    refused({ light: "behind" });
    refused({ details: Array(4).fill(DETAIL) });
    refused({ details: [{ ...DETAIL, shape: "logo" }] });
    refused({ details: [{ ...DETAIL, move: "explode" }] });
    refused({ details: [{ ...DETAIL, amount: 1.2 }] });
    refused({ details: [{ ...DETAIL, shape: [[0, 0], [1, 1]] }] });
    refused({ details: [{ ...DETAIL, colours: ["red;}"] }] });
    refused({ details: [{ ...DETAIL, html: "<b>" }] });
    refused({ haze: Array(7).fill({ tone: "light", strength: 0.1, x: 0, y: 0, w: 1, h: 1 }) });
    refused({ clear: Array(4).fill({ x: 0, y: 0, w: 1, h: 1 }) });
    refused({ script: "alert(1)" });
  });

  it("is explained to Claude in full, with two examples that can be drawn", () => {
    for (const word of [...SHAPES, ...MOVES, ...PLACES, "light", "clear", "haze", "backdrop", "seed", "onDark", "rim", "lean", "spread"]) expect(SCENE_GUIDE, word).toContain(word);
    const [redSky, night] = [groundOf(["#b0503c", "#a04a3a", "#7c3a30", "#5a2c28", "#3a1f1e", "#241516", "#140d0e"]), groundOf(["#1c2a45", "#18243c", "#141e33", "#111a2c", "#0e1524", "#0b111d", "#080d16"])];
    for (const [example, ground] of [[STORM, redSky], [CALM_NIGHT, night]] as const) {
      const scene = sceneRecipe.parse(example);
      expect(unseen(scene, ground)).toEqual([]);
      expect(fitScene(scene, ground).leftOut).toEqual([]);
    }
  });

  it("names a colour nobody would see on this page", () => {
    expect(unseen(recipe(), GROUND)).toEqual([]);
    expect(unseen(recipe({}, { colours: ["#0d0e10"], where: "bottom" }), groundOf(Array<string>(7).fill("#0a0a0a")))).toEqual([expect.stringMatching(/^#0d0e10 \(ash\) can't be seen/)]);
  });

  it("shares out more than there may be, and tones a backdrop until words read on it", () => {
    const { scene, leftOut } = fitScene(recipe({ details: [DETAIL, { ...DETAIL, amount: 0.6 }], backdrop: [{ colour: "#f0f0f0", strength: 0.5, points: OWN_SHAPE }] }), GROUND);
    expect(scene.details.map(({ amount }) => amount)).toEqual([0.625, expect.closeTo(0.375)]);
    expect(contrast(scene.backdrop[0].colour, QUIET.dark)).toBeGreaterThanOrEqual(4.5);
    expect(leftOut).toHaveLength(2);
    expect(fitScene(recipe(), GROUND)).toEqual({ scene: recipe(), leftOut: [] });
  });
});

describe("the pieces", () => {
  it("are the same for the same seed, and others for another", () => {
    const one = inFront(recipe(), PHONE, GROUND);
    expect(inFront(recipe(), PHONE, GROUND)).toEqual(one);
    expect(behind(recipe(), PHONE, GROUND)).toEqual(behind(recipe(), PHONE, GROUND));
    expect(inFront(recipe({ seed: { behind: 11, front: 30 } }), PHONE, GROUND)).not.toEqual(one);
  });

  it.each([["phone", PHONE], ["desktop", DESKTOP]])("never hang in front of a face or anything small on the %s, wherever they stray to", (_, room) => {
    for (const shape of [...SHAPES, OWN_SHAPE]) {
      const scene = recipe({}, { shape });
      const { flocks, large, close } = inFront(scene, room, GROUND);
      const taboo = [...room.quiet, ...clearBoxes(scene, room.poster)];
      const small = flocks.flatMap(({ pieces }) => pieces);
      expect(small.length).toBeGreaterThan(50);
      expect(small.filter((one) => inTheWay(one, taboo, STRAY.small))).toEqual([]);
      expect(large.filter((one) => inTheWay(one, [...taboo, room.title!], STRAY.large + SOFT.large))).toEqual([]);
      expect(close.filter((one) => inTheWay(one, [...taboo, room.title!], STRAY.close + SOFT.close))).toEqual([]);
    }
  });

  it("are few on a calm poster and thin out down a long page", () => {
    const count = (scene: SceneRecipe, room = PHONE) => inFront(scene, room, GROUND).flocks.flatMap(({ pieces }) => pieces);
    expect(count(recipe({}, { amount: 0.15 })).length).toBeLessThan(count(recipe()).length / 4);
    const long = { ...PHONE, height: 1300, goesOn: true };
    const low = (pieces: { y: number }[]) => pieces.filter(({ y }) => y > 1150).length;
    expect(low(count(recipe(), long))).toBeLessThan(low(count(recipe(), { ...long, goesOn: false })) / 2);
  });

  it("stay where they belong", () => {
    const { flocks } = inFront(recipe({}, { where: "bottom" }), PHONE, GROUND);
    expect(flocks.flatMap(({ pieces }) => pieces).every(({ y }) => y > PHONE.height / 2)).toBe(true);
  });

  it("take turns with the other colours where the page swallows them", () => {
    const colours = (low: boolean) => inFront(recipe(), DESKTOP, GROUND).flocks.flatMap(({ pieces }) => pieces).filter(({ y }) => (low ? y > 800 : y < 400)).map(({ colour }) => colour);
    expect(colours(true).filter((one) => one === "#4a4f53").length).toBeGreaterThan(colours(true).length * 0.7);
    expect(new Set(colours(false))).toEqual(new Set(["#0d0e10", "#222527"]));
  });

  it("move in five flocks, whatever there is", () => {
    const flocks = (...amounts: number[]) => inFront(recipe({ details: amounts.map((amount) => ({ ...DETAIL, amount })) }), PHONE, GROUND).flocks.map(({ detail }) => detail);
    expect(flocks(1)).toEqual([0, 0, 0, 0, 0]);
    expect(flocks(0.7, 0.1, 0.2)).toEqual([0, 0, 0, 1, 2]);
  });
});

/** What can be seen of a field through the page, once it has gone this far. */
const through = ({ pieces, step }: Field, { width, height }: Room, part: number) =>
  pieces
    .map(({ x, y, size, colour }) => ({ x: x + step![0] * part, y: y + step![1] * part, size, colour }))
    .filter(({ x, y }) => x > 0.01 && x < width - 0.01 && y > 0.01 && y < height - 0.01)
    .map(({ x, y, size, colour }) => [x.toFixed(3), y.toFixed(3), size.toFixed(3), colour].join())
    .sort();

describe("the loops", () => {
  const ways = (["blow", "fall", "rise"] as const).flatMap((move) => ([-54, 0, 12, 90, 170] as const).flatMap((lean) => (["flake", "drop"] as const).map((shape) => [move, lean, shape] as const)));
  it.each(ways)("of %s at %i° with a %s ends where it began, without a gap on the way", (move, lean, shape) => {
    for (const room of [PHONE, DESKTOP]) {
      const [field] = behind(recipe({}, { move, lean, shape }), room, GROUND);
      const [start, end] = [through(field, room, 0), through(field, room, 1)];
      expect(end).toEqual(start);
      expect(start.length).toBeGreaterThan(100);
      for (const part of [0.25, 0.5, 0.75]) {
        const now = through(field, room, part);
        expect(now.length).toBeGreaterThan(start.length * 0.8);
        expect(now.length).toBeLessThan(start.length * 1.25);
        // Neither half of the page is ever empty, and the drawing covers all of it.
        const lefts = now.filter((one) => Number(one.split(",")[0]) < room.width / 2).length / now.length;
        expect(lefts).toBeGreaterThan(0.35);
        expect(lefts).toBeLessThan(0.65);
        const { l, t, r, b } = field.box;
        const [dx, dy] = [field.step![0] * part, field.step![1] * part];
        expect([l + dx <= 0.01, t + dy <= 0.01, r + dx >= room.width - 0.01, b + dy >= room.height - 0.01]).toEqual([true, true, true, true]);
      }
    }
  });

  it("go the way they say", () => {
    const step = (detail: object) => behind(recipe({}, detail), PHONE, GROUND)[0].step!;
    expect(step({ move: "fall" })[1]).toBeGreaterThan(0);
    expect(step({ move: "rise" })[1]).toBeLessThan(0);
    // The sample's: up to the right is where it leans, down to the left is where it blows.
    expect(step({ move: "blow" })[0]).toBeLessThan(0);
    expect(step({ move: "blow" })[1]).toBeGreaterThan(0);
    expect(behind(recipe({}, { move: "sway" }), PHONE, GROUND)[0].step).toBeNull();
  });

  it.each(MOVES)("in front, %s comes back to its place and never strays further than it may", (move) => {
    const random = seeded(5);
    for (let i = 0; i < 40; i++) {
      const frames = sway(move, 13, 9, random);
      if (move === "still") return expect(frames).toEqual([]);
      expect([frames[0].transform, frames.at(-1)!.transform]).toEqual(["none", "none"]);
      for (const { transform } of frames.slice(1, -1)) {
        const [x, y] = [...transform.matchAll(/(-?[\d.]+)px/g)].map(([, value]) => Number(value));
        expect(Math.hypot(x, y)).toBeLessThanOrEqual(13.02);
      }
    }
  });
});

describe("haze", () => {
  const patch = { tone: "light" as const, strength: 0.3, w: 0.5, h: 0.2 };
  it("is thinned only where words wouldn't read", () => {
    const [clear, over] = fitHaze([{ ...patch, x: 0.9, y: 0.1 }, { ...patch, x: 0.2, y: 0.43 }], PHONE, GROUND);
    expect(clear.strength).toBe(0.3);
    expect(over.strength).toBeLessThan(0.12);
    expect(contrast(groundAt(GROUND, 0.43), QUIET.dark)).toBeGreaterThanOrEqual(4.45);
  });
  it("that makes words easier to read stays", () => {
    expect(fitHaze([{ ...patch, tone: "dark", x: 0.2, y: 0.43 }], PHONE, GROUND)[0].strength).toBe(0.3);
  });
});
