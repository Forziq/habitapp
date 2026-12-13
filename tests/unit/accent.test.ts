import { describe, expect, it } from "vitest";
import { ACCENT_PALETTE, accentStyle, accentTokens, contrast, DEFAULT_ACCENT } from "@/lib/accent";

const CUSTOM = ["#007aff", "#34c759", "#ff9500", "#ff3b30", "#ffff00", "#000000", "#ffffff", "#123456"];
const LIGHT_BACKGROUNDS = ["#edf0f2", "#ffffff", "#e3e8eb"];
const DARK_BACKGROUNDS = ["#0b0f11", "#131a1d", "#1b2428", "#000000"];

describe("accentTokens", () => {
  it.each([...ACCENT_PALETTE.map((accent) => accent.light), ...CUSTOM])("meets contrast floors for %s", (hex) => {
    const tokens = accentTokens(hex);
    for (const [shades, backgrounds] of [
      [tokens.light, LIGHT_BACKGROUNDS],
      [tokens.dark, DARK_BACKGROUNDS],
    ] as const) {
      expect(contrast(shades.on, shades.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(shades.on, shades.hover)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(shades.on, shades.press)).toBeGreaterThanOrEqual(4.5);
      for (const background of backgrounds) expect(contrast(shades.ring, background)).toBeGreaterThanOrEqual(3);
      for (const background of [...backgrounds, shades.soft]) {
        expect(contrast(shades.text, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("uses the drawn light and dark shades for palette accents", () => {
    for (const { light, dark } of ACCENT_PALETTE) {
      const tokens = accentTokens(light);
      expect(tokens.light.accent).toBe(light);
      expect(tokens.dark.accent).toBe(dark);
    }
  });

  it("works out a brighter dark shade for a custom colour", () => {
    expect(contrast(accentTokens("#123456").dark.accent, "#131a1d")).toBeGreaterThanOrEqual(4.5);
  });

  it("falls back to the default accent for anything that isn't #rrggbb", () => {
    expect(accentTokens("red")).toEqual(accentTokens(DEFAULT_ACCENT));
    expect(accentTokens("#fff")).toEqual(accentTokens(DEFAULT_ACCENT));
  });
});

describe("accentStyle", () => {
  it("sets every variable for both appearances", () => {
    const css = accentStyle(DEFAULT_ACCENT);
    expect(css).toMatch(/^:root\{--accent:light-dark\(#08716b,#3ccfc2\);/);
    for (const name of ["hover", "press", "ring", "soft", "text"]) expect(css).toContain(`--accent-${name}:light-dark(#`);
    expect(css).toContain("--on-accent:light-dark(#ffffff,");
  });
});
