import { describe, expect, it } from "vitest";
import { contrast } from "@/lib/accent";
import { pageColours, type Three } from "@/lib/page-colours";
import { mainColours, posterStyle } from "@/lib/poster-colours";

/** A poster made of flat areas: how many pixels of each colour. */
const poster = (areas: [colour: string, pixels: number][]) => Uint8Array.from(areas.flatMap(([hex, count]) => Array.from({ length: count }, () => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))).flat()));
const hueOf = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return r > g && r > b ? "red" : b > r && b > g ? "blue" : "green";
};

const DARK = poster([["#050505", 1800], ["#7a1010", 400], ["#102a5a", 200]]);
const PALE = poster([["#ffffff", 1500], ["#f3d9c8", 700], ["#c8dcf3", 200]]);
const GREY = poster([["#111111", 900], ["#808080", 900], ["#f5f5f5", 600]]);

describe("a poster's colours", () => {
  it("leaves out near-black and near-white, and takes the rest by area and strength", () => {
    const [first, second] = mainColours(DARK) as Three;
    expect([hueOf(first), hueOf(second)]).toEqual(["red", "blue"]);
    expect(mainColours(DARK)).toHaveLength(3);
  });

  it("uses the dark ones when there is nothing else, and none when it's grey", () => {
    expect(mainColours(poster([["#1a0204", 2400]]))).toHaveLength(3);
    expect(mainColours(GREY)).toEqual([]);
    expect(posterStyle(mainColours(GREY))).toBeNull();
    expect(posterStyle(null)).toBeNull();
    expect(posterStyle(["#123456", "red;}", "#123456"])).toBeNull();
  });

  it.each([["dark", DARK], ["pale", PALE], ["loud", poster([["#ffee00", 1200], ["#ff00aa", 1200]])]])("can always be read on when it's %s", (_, pixels) => {
    const { light, dark, accent } = pageColours(mainColours(pixels) as Three);
    for (const ground of light) expect(contrast("#26314a", ground)).toBeGreaterThan(4.5);
    for (const ground of dark) expect(contrast("#d3dae6", ground)).toBeGreaterThan(4.5);
    for (const ground of light) expect(contrast(accent!.light, ground)).toBeGreaterThan(3);
    for (const ground of dark) expect(contrast(accent!.dark, ground)).toBeGreaterThan(3);
    expect(contrast(accent!.onLight, accent!.light)).toBeGreaterThan(4.5);
    expect(contrast(accent!.onDark, accent!.dark)).toBeGreaterThan(4.5);
  });
});
