import { describe, expect, it } from "vitest";
import { ACCENT_PALETTE, accentShades, accentStyle, contrast, DEFAULT_ACCENT, hueOf, statusClash, wheelColour } from "@/lib/accent";

const CUSTOM = ["#007aff", "#34c759", "#ff9500", "#ff3b30", "#ffff00", "#000000", "#ffffff", "#123456", "#1aa3c4", "#808080"];
const PRESETS = ACCENT_PALETTE.map((accent) => accent.light);
const LIGHT_PAGES = ["#edf0f6", "#ffffff", "#f1f3f8"];
const DARK_PAGES = ["#070a12", "#000000", "#111827", "#1b2436"];

describe("accentShades", () => {
  it.each([...PRESETS, ...CUSTOM])("reads everywhere it stands for %s", (hex) => {
    const { light, dark } = accentShades(hex);
    for (const page of LIGHT_PAGES) expect(contrast(light.accent, page)).toBeGreaterThanOrEqual(4.5);
    for (const page of DARK_PAGES) expect(contrast(dark.accent, page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.accent, "#070a12")).toBeGreaterThanOrEqual(7);
    expect(contrast(light.on, light.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.on, dark.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it("uses a preset's own two shades, whatever its case", () => {
    for (const { light, dark } of ACCENT_PALETTE) {
      const shades = accentShades(light.toUpperCase());
      expect(shades.light.accent).toBe(light);
      expect(shades.dark.accent).toBe(dark);
    }
  });

  it("leaves a colour that already reads alone and shifts one that doesn't", () => {
    expect(accentShades("#123456").light.accent).toBe("#123456");
    expect(accentShades("#ffff00").light.accent).not.toBe("#ffff00");
    expect(accentShades("#123456").dark.accent).not.toBe("#123456");
  });

  it("puts white on dark accents and ink on light ones", () => {
    const { light, dark } = accentShades("#1aa3c4");
    expect(light.on).toBe("#ffffff");
    expect(dark.on).toBe("#04111c");
  });

  it("falls back to the default accent for anything that isn't #rrggbb", () => {
    for (const wrong of ["red", "#fff", ""]) expect(accentShades(wrong)).toEqual(accentShades(DEFAULT_ACCENT));
  });
});

describe("accentStyle", () => {
  it("sets the four variables the look is worked out from, and nothing else", () => {
    expect(accentStyle(DEFAULT_ACCENT)).toBe(":root{--accent-light:#0369a1;--accent-dark:#3cc8ff;--on-accent-light:#ffffff;--on-accent-dark:#04111c}");
  });
});

describe("the colour wheel", () => {
  it.each([[0, 1, "#ff0000"], [120, 1, "#00ff00"], [240, 1, "#0000ff"], [60, 0.5, "#ffff80"], [200, 0, "#ffffff"]])("has %s° at %s", (hue, saturation, hex) => {
    expect(wheelColour(hue, saturation)).toBe(hex);
  });

  it("finds a colour's place again", () => {
    for (const hue of [15, 95, 190, 275, 340]) {
      const place = hueOf(wheelColour(hue, 0.7));
      expect(place.hue).toBeCloseTo(hue, 0);
      expect(place.saturation).toBeCloseTo(0.7, 1);
    }
  });
});

describe("statusClash", () => {
  it("says when a colour is close to one that means something", () => {
    expect(statusClash("#34c759")).toBe("Close to the Done green");
    expect(statusClash("#ff9500")).toBe("Close to the Waiting amber");
    expect(statusClash("#ff3b30")).toBe("Close to the Wrong red");
  });

  it("never does for a preset or a grey", () => {
    for (const hex of [...PRESETS, "#808080", "#7f7a7a"]) expect(statusClash(hex)).toBeNull();
  });
});
