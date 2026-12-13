// Contrast-safe shades of the user's accent colour (docs/design.md › Colour).
// Palette accents have a drawn light and dark shade; for a custom colour both are derived.

type Rgb = [number, number, number];

type PaletteAccent = {
  name: string;
  light: string;
  dark: string;
  /** Shades drawn in the design that replace the derived ones. */
  drawn?: { light: Partial<AccentShades>; dark: Partial<AccentShades> };
};

/** The accents offered in Settings. The saved value is the light shade. */
export const ACCENT_PALETTE: PaletteAccent[] = [
  {
    name: "Lagoon",
    light: "#08716b",
    dark: "#3ccfc2",
    drawn: {
      light: { hover: "#065f5a", press: "#054f4b", ring: "#0a8a82", soft: "#d3ece9", text: "#065f5a" },
      dark: { hover: "#8be6dd", press: "#2fb5a9", soft: "#123634", on: "#04201e", text: "#5edbd0" },
    },
  },
  { name: "Cobalt", light: "#1f5fd1", dark: "#7ea6ff" },
  { name: "Violet", light: "#6a3fc9", dark: "#b39bff" },
  { name: "Berry", light: "#b3367a", dark: "#f28cc4" },
  { name: "Slate", light: "#44515a", dark: "#a3b1b9" },
];

export const DEFAULT_ACCENT = ACCENT_PALETTE[0].light;

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

// What accent-coloured text and rings sit on: ground, surface and raised (globals.css).
const LIGHT_BACKGROUNDS = ["#edf0f2", "#ffffff", "#e3e8eb"].map(parseHex);
const DARK_BACKGROUNDS = ["#0b0f11", "#131a1d", "#1b2428"].map(parseHex);
const DARK_SURFACE = DARK_BACKGROUNDS[1];

const TEXT_CONTRAST = 4.5; // WCAG AA for normal text
const UI_CONTRAST = 3; // WCAG 1.4.11 for rings, toggles and icons

export type AccentShades = {
  /** Button fills, done squares, the tab marker. */
  accent: string;
  hover: string;
  press: string;
  /** Rings and chart bars. */
  ring: string;
  /** Tinted background. */
  soft: string;
  /** Text and icons on the accent fill. */
  on: string;
  /** Accent-coloured text on ground, surface, raised and soft. */
  text: string;
};

export type AccentTokens = { light: AccentShades; dark: AccentShades };

function parseHex(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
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

function ratio(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function contrast(a: string, b: string): number {
  return ratio(parseHex(a), parseHex(b));
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return from.map((c, i) => Math.round(c + (to[i] - c) * amount)) as Rgb;
}

/** Mixes `base` towards `towards` in 1% steps until it reaches `target` against every background. */
function adjust(base: Rgb, towards: Rgb, backgrounds: Rgb[], target: number): Rgb {
  for (let step = 0; step < 100; step++) {
    const candidate = mix(base, towards, step / 100);
    if (backgrounds.every((background) => ratio(candidate, background) >= target)) return candidate;
  }
  return towards;
}

function lightShades(base: Rgb): AccentShades {
  const accent = adjust(base, BLACK, LIGHT_BACKGROUNDS.slice(0, 2), TEXT_CONTRAST);
  const soft = mix(accent, WHITE, 0.82);
  return hexes({
    accent,
    hover: mix(accent, BLACK, 0.16),
    press: mix(accent, BLACK, 0.3),
    ring: adjust(mix(accent, WHITE, 0.12), BLACK, LIGHT_BACKGROUNDS, UI_CONTRAST),
    soft,
    on: WHITE,
    text: adjust(mix(accent, BLACK, 0.16), BLACK, [...LIGHT_BACKGROUNDS, soft], TEXT_CONTRAST),
  });
}

function darkShades(base: Rgb): AccentShades {
  const accent = adjust(base, WHITE, DARK_BACKGROUNDS, TEXT_CONTRAST);
  const soft = mix(accent, DARK_SURFACE, 0.84);
  return hexes({
    accent,
    hover: mix(accent, WHITE, 0.4),
    press: adjust(mix(accent, BLACK, 0.12), WHITE, DARK_BACKGROUNDS, TEXT_CONTRAST),
    ring: accent,
    soft,
    on: mix(accent, BLACK, 0.85),
    text: adjust(mix(accent, WHITE, 0.17), WHITE, [...DARK_BACKGROUNDS, soft], TEXT_CONTRAST),
  });
}

function hexes(shades: Record<keyof AccentShades, Rgb>): AccentShades {
  return Object.fromEntries(Object.entries(shades).map(([key, rgb]) => [key, toHex(rgb)])) as AccentShades;
}

export function accentTokens(saved: string): AccentTokens {
  const hex = /^#[0-9a-f]{6}$/i.test(saved) ? saved.toLowerCase() : DEFAULT_ACCENT;
  const palette = ACCENT_PALETTE.find((accent) => accent.light === hex);
  return {
    light: { ...lightShades(parseHex(hex)), ...palette?.drawn?.light },
    dark: { ...darkShades(parseHex(palette?.dark ?? hex)), ...palette?.drawn?.dark },
  };
}

const VARIABLES: Record<keyof AccentShades, string> = {
  accent: "--accent",
  hover: "--accent-hover",
  press: "--accent-press",
  ring: "--accent-ring",
  soft: "--accent-soft",
  on: "--on-accent",
  text: "--accent-text",
};

/** CSS for a <style> element: the accent variables, switching with the page's color-scheme. */
export function accentStyle(saved: string): string {
  const { light, dark } = accentTokens(saved);
  const declarations = (Object.keys(VARIABLES) as (keyof AccentShades)[])
    .map((key) => `${VARIABLES[key]}:light-dark(${light[key]},${dark[key]})`)
    .join(";");
  // A toast is an ink panel, the opposite of the page, so its action takes the other appearance's shade.
  return `:root{${declarations};--toast-action:light-dark(${dark.text},${light.text})}`;
}
