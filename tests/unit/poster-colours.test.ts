import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/accent";
import { toLab } from "@/lib/oklab";
import { mainColours, posterPage } from "@/lib/poster-colours";
import { backgroundBands, groundAt, groundOf, QUIET, type Ground } from "@/lib/poster-ground";

const [WIDTH, HEIGHT] = [96, 144];
const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
/** A poster drawn pixel by pixel. */
const draw = (colourAt: (x: number, y: number) => string) => Uint8Array.from(Array.from({ length: WIDTH * HEIGHT }, (_, i) => channels(colourAt(i % WIDTH, Math.floor(i / WIDTH)))).flat());
/** One made of flat areas: how many pixels of each colour. */
const poster = (areas: [colour: string, pixels: number][]) => Uint8Array.from(areas.flatMap(([hex, count]) => Array.from({ length: count }, () => channels(hex)).flat()));
const bandsOf = (rgb: Uint8Array) => backgroundBands(rgb, WIDTH, HEIGHT);
const lightness = (hex: string) => toLab(hex)[0];
const hueOf = (hex: string) => {
  const [r, g, b] = channels(hex);
  return r > g && r > b ? "red" : b > r && b > g ? "blue" : "green";
};
const OWN = "#0369a1";

describe("a poster's strongest colours", () => {
  it("leaves out near-black and near-white, and puts the strongest first", () => {
    expect(mainColours(poster([["#050505", 1800], ["#7a1010", 400], ["#102a5a", 200]])).map(hueOf)).toEqual(["red", "blue"]);
    expect(mainColours(poster([["#ffffff", 1500], ["#a8ccf5", 700], ["#c03020", 200]])).map(hueOf)).toEqual(["red", "blue"]);
  });

  it("takes one strong colour in a grey poster over a lot of something muddy", () => {
    const [first] = mainColours(poster([["#8a8d90", 7000], ["#6e5c60", 2600], ["#a01c2e", 120], ["#7c1424", 120]]));
    expect(hueOf(first)).toBe("red");
    expect(contrast(first, "#a01c2e")).toBeLessThan(1.4);
  });

  it("uses the dark ones when there is nothing else, and none when it's grey", () => {
    expect(mainColours(poster([["#2a0204", 2400]])).map(hueOf)).toEqual(["red"]);
    expect(mainColours(poster([["#111111", 900], ["#808080", 900], ["#f5f5f5", 600]]))).toEqual([]);
    // The letters of a title are a detail.
    expect(mainColours(poster([["#808080", 2390], ["#ff0000", 10]]))).toEqual([]);
  });
});

/** Pale at the top, black at the foot, with someone in red in the middle. */
const sky = (y: number) => (y < HEIGHT / 2 ? "#aab0b4" : y < (HEIGHT * 6) / 7 ? "#50565a" : "#040404");
const person = (x: number, y: number) => (x > WIDTH / 4 && x < (WIDTH * 3) / 4 ? "#a01020" : sky(y));

describe("a poster's background", () => {
  it("is read beside what the poster is about, from top to bottom", () => {
    const bands = bandsOf(draw(person));
    expect(bands).toHaveLength(7);
    expect(bands[0]).toBe("#aab0b4");
    expect(bands[4]).toBe("#50565a");
    expect(bands[6]).toBe("#040404");
  });

  it.each([["white", "#ffffff"], ["black", "#000000"]])("skips a plain %s border, wider on one side too", (_, border) => {
    const framed = draw((x, y) => (x < 5 || x >= WIDTH - 5 || y < 5 || y >= HEIGHT - 16 ? border : "#6688aa"));
    expect(new Set(bandsOf(framed))).toEqual(new Set(["#6688aa"]));
  });

  it("keeps a white sky and a black foot, which aren't a border", () => {
    const bands = bandsOf(draw((_, y) => (y < 60 ? "#ffffff" : y < 100 ? "#7090b0" : "#000000")));
    expect([bands[0], bands[6]]).toEqual(["#ffffff", "#000000"]);
  });

  it("leaves out corners that are round in the picture", () => {
    const round = draw((x, y) => (Math.min(x, WIDTH - 1 - x) + Math.min(y, HEIGHT - 1 - y) < 7 ? "#4a1c2c" : "#aab0b4"));
    expect(new Set(bandsOf(round))).toEqual(new Set(["#aab0b4"]));
  });
});

const GROUNDS: [name: string, bands: string[], side: Ground["side"]][] = [
  ["a pale sky over a black foot", bandsOf(draw(person)), "dark"],
  ["white to black", ["#ffffff", "#d5d5d5", "#aaaaaa", "#808080", "#555555", "#2a2a2a", "#000000"], "dark"],
  ["all white", Array<string>(7).fill("#ffffff"), "light"],
  ["all black", Array<string>(7).fill("#000000"), "dark"],
  ["pale", ["#f3d9c8", "#f0e2d0", "#e8dcd0", "#d9d2cc", "#c8dcf3", "#b9c9dd", "#a8b8cc"], "light"],
  ["loud", ["#ffee00", "#ffcc00", "#ff9900", "#ff5500", "#ff2288", "#ff00aa", "#cc00cc"], "light"],
  ["grey in the middle", Array<string>(7).fill("#7d7d7d"), "light"],
];

describe("a title's page", () => {
  it.each(GROUNDS)("reads everywhere on %s", (_, bands, side) => {
    const ground = groundOf(bands);
    expect(ground.side).toBe(side);
    // Between two stops too.
    for (let at = 0; at <= 1; at += 0.02) expect(contrast(groundAt(ground, at), QUIET[side])).toBeGreaterThan(4.45);
    for (const colours of [["#a01c2e"], ["#ffee00"], []]) {
      const { css } = posterPage(colours, ground, OWN)!;
      const value = (name: string) => css.match(new RegExp(`--${name}:(#[0-9a-f]{6})`))![1];
      for (const stop of ground.colours) {
        expect(contrast(value(`accent-${side}`), stop)).toBeGreaterThanOrEqual(3);
        expect(contrast(value("accent-words"), stop)).toBeGreaterThanOrEqual(4.5);
      }
      for (const mode of ["light", "dark"]) expect(contrast(value(`on-accent-${mode}`), value(`accent-${mode}`))).toBeGreaterThan(4.5);
    }
  });

  it("keeps the order of its colours, and leaves alone what reads already", () => {
    const { colours } = groundOf(GROUNDS[1][1]);
    expect(colours.map(lightness)).toEqual(colours.map(lightness).toSorted((a, b) => b - a));
    expect(groundOf(GROUNDS[4][1]).colours).toEqual(GROUNDS[4][1]);
  });

  it("is a grey page for a grey poster, with his own accent on it", () => {
    const page = posterPage([], groundOf(Array<string>(7).fill("#d0d0d0")), OWN)!;
    expect(page.css).toContain(`--accent-light:${OWN}`);
    expect(page.ground.side).toBe("light");
  });

  it("keeps the app's look without a poster, or with colours that aren't any", () => {
    expect(posterPage(["#123456"], null, OWN)).toBeNull();
    expect(posterPage(["#123456"], { side: "dark", colours: [...Array<string>(6).fill("#123456"), "red;}"] }, OWN)).toBeNull();
  });
});
