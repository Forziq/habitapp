import { describe, expect, it } from "vitest";
import { accentStyle, accentTokens, contrast, DEFAULT_ACCENT } from "@/lib/accent";

const SWATCHES = ["#007aff", "#34c759", "#ff9500", "#ff3b30", "#af52de", "#5856d6", "#ff2d55", "#30b0c7"];
const LIGHT_BG = ["#f2f2f7", "#ffffff", "#e3e3e9"];
const DARK_BG = ["#1c1c1e", "#2c2c2e", "#3e3e42"];

describe("accentTokens", () => {
  it.each([...SWATCHES, "#ffff00", "#000000", "#ffffff", "#123456"])("meets contrast floors for %s", (hex) => {
    const { light, dark } = accentTokens(hex);
    expect(contrast(light.fill, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.fill, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    for (const bg of LIGHT_BG) {
      expect(contrast(light.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light.accent, bg)).toBeGreaterThanOrEqual(3);
    }
    for (const bg of DARK_BG) {
      expect(contrast(dark.text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.accent, bg)).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps a colour that already passes unchanged", () => {
    expect(accentTokens("#3634a3").light.text).toBe("#3634a3");
    expect(accentTokens("#ff9500").dark.text).toBe("#ff9500");
  });

  it("only darkens the default blue a little for white labels", () => {
    expect(accentTokens(DEFAULT_ACCENT).light.fill).toBe("#0071ed");
  });

  it("falls back to the default accent for anything that isn't #rrggbb", () => {
    expect(accentTokens("red")).toEqual(accentTokens(DEFAULT_ACCENT));
    expect(accentTokens("#fff")).toEqual(accentTokens(DEFAULT_ACCENT));
  });
});

describe("accentStyle", () => {
  it("sets the three variables for light and dark", () => {
    const css = accentStyle("#34c759");
    expect(css).toMatch(/^:root\{--accent:#[0-9a-f]{6};--accent-fill:#[0-9a-f]{6};--accent-text:#[0-9a-f]{6};\}/);
    expect(css).toContain("@media (prefers-color-scheme: dark){:root{--accent:#34c759;");
  });
});
