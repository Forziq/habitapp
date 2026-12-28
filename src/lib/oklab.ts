// Colours in OKLab, where the same lightness looks equally light in every colour.
export type Lab = [lightness: number, a: number, b: number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function toLab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

export function toHex([L, a, b]: Lab): string {
  const l = (L + 0.3963 * a + 0.2158 * b) ** 3;
  const m = (L - 0.1056 * a - 0.0639 * b) ** 3;
  const s = (L - 0.0895 * a - 1.2915 * b) ** 3;
  const channels = [4.0767 * l - 3.3077 * m + 0.231 * s, -1.2684 * l + 2.6098 * m - 0.3413 * s, -0.0042 * l - 0.7034 * m + 1.7076 * s];
  return `#${channels.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, v)))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** How far from grey. */
export const strength = ([, a, b]: Lab) => Math.hypot(a, b);

/** The same from a pixel. */
export const pixelLab = (r: number, g: number, b: number): Lab => toLab(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`);

/** The same hue at a set lightness, and no stronger than `most`. */
export function tone(hex: string, lightness: number, most: number): string {
  const lab = toLab(hex);
  const keep = Math.min(1, most / (strength(lab) || 1));
  return toHex([lightness, lab[1] * keep, lab[2] * keep]);
}
