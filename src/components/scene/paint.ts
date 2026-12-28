// Draws the pieces of a scene on canvases. Depth is focus: a piece is sharp at the poster and softer the further it is from
// it. The blur is part of the drawing, worked out once, so nothing is blurred again while it moves.
import { contrast } from "@/lib/accent";
import { toHex, toLab } from "@/lib/oklab";
import type { Ground } from "@/lib/poster-ground";
import type { SceneRecipe } from "@/lib/scene";
import { GLOW, kindOf, lightFrom, type Piece, type Point, type Rect } from "@/lib/scene-pieces";

type Pen = CanvasRenderingContext2D;
export type Sheet = { canvas: HTMLCanvasElement; pen: Pen; /** Canvas pixels to one of the page's. */ sharpness: number };

/** Safari draws nothing on a canvas with more pixels than this. */
const MOST_PIXELS = 12_000_000;

/** A canvas over a part of the page, drawn on in the page's own coordinates. */
export function sheet(box: Rect, sharpness: number): Sheet {
  const [width, height] = [box.r - box.l, box.b - box.t];
  const scale = Math.min(sharpness, Math.sqrt(MOST_PIXELS / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  Object.assign(canvas.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${width}px`, height: `${height}px` });
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("No canvas to draw a scene on.");
  pen.setTransform(scale, 0, 0, scale, -box.l * scale, -box.t * scale);
  return { canvas, pen, sharpness: scale };
}

/** Blurs what's on a small canvas, `radius` in the page's pixels: three passes of a box come close to a real blur, and work in every browser. */
export function soften({ canvas, pen, sharpness }: Sheet, radius: number): void {
  const reach = Math.round((Math.sqrt(4 * (radius * sharpness) ** 2 + 1) - 1) / 2);
  const { width, height } = canvas;
  if (reach < 1) return;
  const picture = pen.getImageData(0, 0, width, height);
  const from = new Float32Array(picture.data.length);
  // Colours count by how solid they are, or the empty pixels round a piece would darken its edge.
  for (let i = 0; i < from.length; i += 4) {
    const alpha = picture.data[i + 3];
    for (let c = 0; c < 3; c++) from[i + c] = (picture.data[i + c] * alpha) / 255;
    from[i + 3] = alpha;
  }
  const line = new Float32Array(Math.max(width, height) * 4);
  const pass = (count: number, start: number, step: number) => {
    const wide = 2 * reach + 1;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let i = -reach; i < count; i++) {
        if (i + reach < count) sum += from[start + (i + reach) * step + c];
        if (i - reach - 1 >= 0) sum -= from[start + (i - reach - 1) * step + c];
        if (i >= 0) line[i * 4 + c] = sum / wide;
      }
      for (let i = 0; i < count; i++) from[start + i * step + c] = line[i * 4 + c];
    }
  };
  for (let round = 0; round < 3; round++) {
    for (let y = 0; y < height; y++) pass(width, y * width * 4, 4);
    for (let x = 0; x < width; x++) pass(height, x * 4, width * 4);
  }
  for (let i = 0; i < from.length; i += 4) {
    const alpha = from[i + 3];
    for (let c = 0; c < 3; c++) picture.data[i + c] = alpha > 0 ? (from[i + c] * 255) / alpha : 0;
    picture.data[i + 3] = alpha;
  }
  pen.putImageData(picture, 0, 0);
}

function trace(pen: Pen, points: readonly Point[], curved: boolean): void {
  pen.beginPath();
  if (!curved) points.forEach(([x, y]) => pen.lineTo(x, y));
  else {
    const middle = ([ax, ay]: Point, [bx, by]: Point): Point => [(ax + bx) / 2, (ay + by) / 2];
    pen.moveTo(...middle(points.at(-1)!, points[0]));
    points.forEach((point, i) => pen.quadraticCurveTo(...point, ...middle(point, points[(i + 1) % points.length])));
  }
  pen.closePath();
}

const withAlpha = (hex: string, alpha: number) => `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
/** Smaller than this, nobody sees which side is lit. */
const LIT_FROM = 3.4;

export type Look = Pick<SceneRecipe, "light" | "details"> & { /** What the light is made of: nearly white, with a little of the page in it. */ rim: string };
export function lookOf({ light, details }: SceneRecipe, ground: Ground): Look {
  const [, a, b] = toLab(ground.colours[0]);
  return { light, details, rim: toHex([0.89, a * 0.5, b * 0.5]) };
}

const isRound = (shape: unknown) => shape === "snow" || shape === "dust" || shape === "bubble" || shape === "petal" || shape === "leaf" || shape === "drop";

/** One piece in its place, as sharp as the canvas is. */
export function paint(pen: Pen, one: Piece, { light, details, rim }: Look): void {
  const detail = details[one.detail];
  const { shape } = detail;
  const { glows } = kindOf(detail);
  const [lx, ly] = lightFrom(light);
  pen.save();
  pen.translate(one.x, one.y);
  pen.globalAlpha = one.alpha;
  if (glows) {
    const reach = (one.size * GLOW) / 2;
    const halo = pen.createRadialGradient(0, 0, 0, 0, 0, reach);
    halo.addColorStop(0, withAlpha(one.colour, 0.55));
    halo.addColorStop(0.35, withAlpha(one.colour, 0.2));
    halo.addColorStop(1, withAlpha(one.colour, 0));
    pen.fillStyle = halo;
    pen.fillRect(-reach, -reach, 2 * reach, 2 * reach);
  }
  pen.rotate(one.turn);
  trace(pen, one.points, isRound(shape));
  if (shape === "bubble") {
    pen.fillStyle = withAlpha(one.colour, 0.1);
    pen.fill();
    pen.lineWidth = Math.max(0.6, one.size * 0.05);
    pen.strokeStyle = withAlpha(one.colour, 0.75);
    pen.stroke();
    pen.rotate(-one.turn);
    const [x, y, r] = [lx * one.size * 0.24, ly * one.size * 0.24, one.size * 0.13];
    const spot = pen.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, withAlpha("#ffffff", 0.9));
    spot.addColorStop(1, withAlpha("#ffffff", 0));
    pen.fillStyle = spot;
    pen.fillRect(x - r, y - r, 2 * r, 2 * r);
    pen.restore();
    return;
  }
  if (glows) {
    // The heart of something that burns is nearly white.
    const [lightness, a, b] = toLab(one.colour);
    pen.fillStyle = toHex([Math.min(0.97, lightness + 0.18), a * 0.6, b * 0.6]);
    pen.fill();
  } else if (shape === "drop") {
    const [head, tail] = [one.points[3][0], one.points[0][0]];
    const streak = pen.createLinearGradient(tail, 0, head, 0);
    streak.addColorStop(0, withAlpha(one.colour, 0));
    streak.addColorStop(1, withAlpha(one.colour, 0.85));
    pen.fillStyle = streak;
    pen.fill();
  } else {
    pen.fillStyle = shape === "dust" ? withAlpha(one.colour, 0.7) : one.colour;
    pen.fill();
  }
  if (shape === "leaf" && one.size > LIT_FROM) {
    pen.beginPath();
    pen.moveTo(one.points[0][0] * 0.9, 0);
    pen.lineTo(one.points[4][0] * 0.8, 0);
    pen.lineWidth = Math.max(0.4, one.size * 0.04);
    pen.strokeStyle = withAlpha("#000000", 0.25);
    pen.stroke();
    trace(pen, one.points, true);
  }
  // A rim on the side of the light and a curl of shade on the other make it a thing, not a hole.
  if (detail.rim && !glows && shape !== "drop" && one.size > LIT_FROM) {
    pen.clip();
    pen.rotate(-one.turn);
    const r = one.size;
    const shine = pen.createLinearGradient(lx * r * 0.85, ly * r * 0.7, -lx * r * 0.8, -ly * r * 0.6);
    shine.addColorStop(0, withAlpha(rim, 0.62));
    shine.addColorStop(0.34, withAlpha(rim, 0.18));
    shine.addColorStop(0.62, withAlpha("#000000", 0));
    shine.addColorStop(1, withAlpha("#000000", contrast(one.colour, "#ffffff") > 4 ? 0.5 : 0.24));
    pen.fillStyle = shine;
    pen.fillRect(-r * 3, -r * 3, r * 6, r * 6);
  }
  pen.restore();
}

/** Its shadow on the poster, further off the further in front it hangs. */
export function shadow(pen: Pen, one: Piece, [dx, dy]: Point, curved: boolean): void {
  pen.save();
  pen.translate(one.x + dx, one.y + dy);
  pen.rotate(one.turn);
  pen.globalAlpha = one.depth > 10 ? 0.5 : 0.42;
  pen.fillStyle = "#000000";
  trace(pen, one.points, curved);
  pen.fill();
  pen.restore();
}
export const shadowOffset = ({ light }: Look, { depth }: Piece): Point => { const [x, y] = lightFrom(light); return [-x * depth, -y * depth]; };
/** Light throws none, and neither does something you can see through. */
export const throwsShadow = ({ details }: Look, { detail }: Piece) => !kindOf(details[detail]).glows && !["bubble", "drop", "dust"].includes(details[detail].shape as string);
export const isCurved = ({ details }: Look, { detail }: Piece) => isRound(details[detail].shape);

/** A curve that ends at the page's edge goes on past it, or its corners would be round there. */
const past = (at: number) => (at <= 0 ? -0.25 : at >= 1 ? 1.25 : at);

/** A plain shape far behind, on the whole page. */
export function paintBackdrop(pen: Pen, { points, curved, colour, strength }: SceneRecipe["backdrop"][number], width: number, height: number): void {
  pen.globalAlpha = strength;
  pen.fillStyle = colour;
  trace(pen, points.map(([x, y]) => (curved ? [past(x) * width, past(y) * height] : [x * width, y * height])), curved);
  pen.fill();
  pen.globalAlpha = 1;
}
