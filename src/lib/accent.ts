// The accent colour: what Egor picked, turned into one shade for light mode and one for dark that always read.
// Only the accent follows it: buttons, the current item, focus and the field's glow. Rings and status colours never do.

type Rgb = [number, number, number];

/** The accents offered in Settings. The saved value is the light shade. None of them is green, amber or red: those mean done, waiting and wrong. */
export const ACCENT_PALETTE = [
  { name: "Synapse", light: "#0369a1", dark: "#3cc8ff" },
  { name: "Iris", light: "#4f46e5", dark: "#a5a1ff" },
  { name: "Violet", light: "#7c3aed", dark: "#c4a5ff" },
  { name: "Orchid", light: "#a8219a", dark: "#f59be6" },
  { name: "Graphite", light: "#334155", dark: "#cbd5e1" },
] as const;

export const DEFAULT_ACCENT: string = ACCENT_PALETTE[0].light;

/** How many colours of his own Egor can keep. */
export const ACCENT_SLOTS = 4;

/** One of them: the colour as picked, which its two shades are worked out from. */
export type AccentSlot = { colour: string; name: string };

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const INK: Rgb = [4, 17, 28];

// What the accent stands on (lifeos.css): the ground, sheets, and the fields inside them.
const LIGHT_GROUNDS = ["#edf0f6", "#ffffff", "#f1f3f8"].map(parseHex);
const DARK_GROUNDS = ["#070a12", "#000000"].map(parseHex);
const DARK_SURFACES = ["#111827", "#1b2436"].map(parseHex);

const TEXT_CONTRAST = 4.5; // WCAG AA for normal text
const DARK_CONTRAST = 7; // A light accent on a dark page can afford more

export type AccentShade = {
  accent: string;
  /** Text and icons on the accent: white or ink, whichever reads better. */
  on: string;
  /** The accent against its page. */
  contrast: number;
};

export type AccentShades = { light: AccentShade; dark: AccentShade };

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

/** One colour with a part of another in it: 0 is all `a`, 1 all `b`. */
export function mixed(a: string, b: string, part: number): string {
  const [from, to] = [parseHex(a), parseHex(b)];
  return toHex(from.map((c, i) => c + (to[i] - c) * part) as Rgb);
}

/** Mixes `base` towards `towards` in 1% steps until it is far enough from everything it stands on. */
function mixUntil(base: Rgb, towards: Rgb, reads: (candidate: Rgb) => boolean): Rgb {
  for (let step = 0; step < 100; step++) {
    const candidate = base.map((c, i) => Math.round(c + (towards[i] - c) * (step / 100))) as Rgb;
    if (reads(candidate)) return candidate;
  }
  return towards;
}

const against = (candidate: Rgb, grounds: Rgb[], target: number) => grounds.every((ground) => ratio(candidate, ground) >= target);

function shade(accent: Rgb, ground: Rgb): AccentShade {
  return { accent: toHex(accent), on: toHex(ratio(WHITE, accent) >= ratio(INK, accent) ? WHITE : INK), contrast: ratio(accent, ground) };
}

export function isColour(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

/** A preset's own two shades, or a picked colour made darker for light mode and lighter for dark until text always reads. */
export function accentShades(saved: string): AccentShades {
  const hex = isColour(saved) ? saved.toLowerCase() : DEFAULT_ACCENT;
  const preset = ACCENT_PALETTE.find((accent) => accent.light === hex);
  const base = parseHex(hex);
  const light = preset ? base : mixUntil(base, BLACK, (candidate) => against(candidate, LIGHT_GROUNDS, TEXT_CONTRAST));
  const dark = preset
    ? parseHex(preset.dark)
    : mixUntil(base, WHITE, (candidate) => against(candidate, DARK_GROUNDS, DARK_CONTRAST) && against(candidate, DARK_SURFACES, TEXT_CONTRAST));
  return { light: shade(light, LIGHT_GROUNDS[0]), dark: shade(dark, DARK_GROUNDS[0]) };
}

/** CSS for a <style> element: the four variables everything accent-coloured is worked out from (lifeos.css). */
export function accentStyle(saved: string): string {
  const { light, dark } = accentShades(saved);
  return `:root{--accent-light:${light.accent};--accent-dark:${dark.accent};--on-accent-light:${light.on};--on-accent-dark:${dark.on}}`;
}

/** Hue in degrees and saturation from 0 to 1, as they lie on a colour wheel. */
export function hueOf(hex: string): { hue: number; saturation: number } {
  const [r, g, b] = parseHex(hex).map((c) => c / 255);
  const high = Math.max(r, g, b);
  const spread = high - Math.min(r, g, b);
  if (spread === 0) return { hue: 0, saturation: 0 };
  const sector = high === r ? ((g - b) / spread + 6) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return { hue: sector * 60, saturation: spread / high };
}

/** The colour at a place on the wheel, at full brightness. */
export function wheelColour(hue: number, saturation: number): string {
  const channel = (n: number) => {
    const k = (n + hue / 60) % 6;
    return 255 * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([channel(5), channel(3), channel(1)]);
}

/** Hues that already mean something, with how far a colour has to stay away not to be taken for them. */
const STATUS_HUES = [
  { hue: hueOf("#15803d").hue, name: "the Done green" },
  { hue: hueOf("#9a4a07").hue, name: "the Waiting amber" },
  { hue: hueOf("#b42318").hue, name: "the Wrong red" },
];
const TOO_CLOSE = 20;
/** Greys have a hue too, but nobody sees it. */
const GREY = 0.2;

/** "Close to the Done green": a colour near a status is allowed, with a word about it. */
export function statusClash(hex: string): string | null {
  const { hue, saturation } = hueOf(hex);
  if (saturation < GREY) return null;
  const apart = (other: number) => Math.min(Math.abs(hue - other), 360 - Math.abs(hue - other));
  const nearest = STATUS_HUES.reduce((best, status) => (apart(status.hue) < apart(best.hue) ? status : best));
  return apart(nearest.hue) <= TOO_CLOSE ? `Close to ${nearest.name}` : null;
}
