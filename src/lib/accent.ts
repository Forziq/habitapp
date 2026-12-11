// Contrast-safe variants of the user's accent colour (docs/design.md › Colour).
// Any colour can be picked, so the variants are derived, not looked up.

type Rgb = [number, number, number];

export const DEFAULT_ACCENT = "#007aff";

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
// What accent sits on: --bg and --surface, plus --fill composited on the darkest (light) or
// lightest (dark) surface, so tinted buttons and the ring track pass too.
const LIGHT_SURFACES: Rgb[] = [[242, 242, 247], WHITE, [227, 227, 233]];
const DARK_SURFACES: Rgb[] = [[28, 28, 30], [44, 44, 46], [62, 62, 66]];

const TEXT_CONTRAST = 4.5; // WCAG AA for normal text
const UI_CONTRAST = 3; // WCAG 1.4.11 for rings, toggles and icons

export type AccentTokens = {
  light: { accent: string; fill: string; text: string };
  dark: { accent: string; fill: string; text: string };
};

function parseHex(hex: string): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(hex) ?? /^#([0-9a-f]{6})$/i.exec(DEFAULT_ACCENT)!;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string | Rgb, b: string | Rgb): number {
  const la = luminance(typeof a === "string" ? parseHex(a) : a);
  const lb = luminance(typeof b === "string" ? parseHex(b) : b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return from.map((c, i) => c + (to[i] - c) * amount) as Rgb;
}

/** Mixes `base` towards `towards` in 1% steps until it reaches `ratio` against every background. */
function adjust(base: Rgb, towards: Rgb, backgrounds: Rgb[], ratio: number): string {
  for (let step = 0; step <= 100; step++) {
    const candidate = mix(base, towards, step / 100);
    const rounded = parseHex(toHex(candidate));
    if (backgrounds.every((bg) => contrast(rounded, bg) >= ratio)) return toHex(rounded);
  }
  return toHex(towards);
}

export function accentTokens(hex: string): AccentTokens {
  const base = parseHex(hex);
  const fill = adjust(base, BLACK, [WHITE], TEXT_CONTRAST);
  return {
    light: {
      accent: adjust(base, BLACK, LIGHT_SURFACES, UI_CONTRAST),
      fill,
      text: adjust(base, BLACK, LIGHT_SURFACES, TEXT_CONTRAST),
    },
    dark: {
      accent: adjust(base, WHITE, DARK_SURFACES, UI_CONTRAST),
      fill,
      text: adjust(base, WHITE, DARK_SURFACES, TEXT_CONTRAST),
    },
  };
}

/** CSS for a <style> element: the six accent variables for light and dark appearance. */
export function accentStyle(hex: string): string {
  const { light, dark } = accentTokens(hex);
  const vars = (t: AccentTokens["light"]) =>
    `--accent:${t.accent};--accent-fill:${t.fill};--accent-text:${t.text};`;
  return `:root{${vars(light)}}@media (prefers-color-scheme: dark){:root{${vars(dark)}}}`;
}
