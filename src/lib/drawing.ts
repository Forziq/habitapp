// What Egor draws on a screenshot: shapes in fractions of the picture, kept beside it so the picture itself never
// changes. The same function draws them on the page and into the copy Claude gets.
import { z } from "zod";

export const DRAW_TOOLS = ["pen", "line", "arrow", "box"] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];
/** Charts come in any colour, so these four are fixed: they're part of the picture, not of the app's look. */
export const DRAW_COLOURS = { yellow: "#ffd23f", blue: "#4aa8ff", red: "#ff5d5d", green: "#3ddc84" } as const;
/** Under every line, so it shows on a light chart and a dark one. times: of the line's own width. */
export const DRAW_EDGE = { colour: "#000", opacity: 0.55, times: 2.2 };
export type DrawColour = keyof typeof DRAW_COLOURS;
export const DRAW_COLOUR_NAMES = Object.keys(DRAW_COLOURS) as [DrawColour, ...DrawColour[]];

export const MOST_SHAPES = 40;
export const MOST_POINTS = 120;
const fraction = z.number().min(0).max(1);
const point = z.tuple([fraction, fraction]);
export type Point = z.output<typeof point>;

export const shapeSchema = z.strictObject({
  tool: z.enum(DRAW_TOOLS),
  colour: z.enum(DRAW_COLOUR_NAMES),
  points: z.array(point).min(2).max(MOST_POINTS).describe("[across, down], each 0 to 1 of the picture. A line, arrow and box have two: start and end, or opposite corners."),
});
export type Shape = z.output<typeof shapeSchema>;
export const drawingSchema = z.array(shapeSchema).max(MOST_SHAPES, `At most ${MOST_SHAPES} marks on one picture.`);
export type Drawing = z.output<typeof drawingSchema>;

/** Of the picture's width. */
const STROKE = 0.0035;
const HEAD = 0.018;
/** Rounded, so a drawing stays small and reads the same after it's saved. */
const tidy = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
export const at = (x: number, y: number): Point => [tidy(x), tidy(y)];

const far = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);
/** How far a point is from the line between two others. */
function away([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const length = Math.hypot(bx - ax, by - ay);
  return length === 0 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
}

/** A freehand line without the points it can do without (Ramer–Douglas–Peucker), and never more than can be kept. */
export function simplify(points: Point[], within = 0.0012): Point[] {
  if (points.length <= 2) return points;
  const keep = (from: number, to: number): Point[] => {
    let [worst, index] = [0, 0];
    for (let i = from + 1; i < to; i++) {
      const distance = away(points[i], points[from], points[to]);
      if (distance > worst) [worst, index] = [distance, i];
    }
    return worst > within ? [...keep(from, index).slice(0, -1), ...keep(index, to)] : [points[from], points[to]];
  };
  const kept = keep(0, points.length - 1);
  return kept.length > MOST_POINTS ? simplify(points, within * 1.6) : kept;
}

/** Null for a tap or a slip: too small to have been meant. */
export function finished(shape: Shape): Shape | null {
  const points = shape.tool === "pen" ? simplify(shape.points) : shape.points;
  const reach = Math.max(...points.map((one) => far(one, points[0])));
  return points.length < 2 || reach < 0.006 ? null : { ...shape, points };
}

/** The outline of a shape as an SVG path, on a picture of this size. */
export function shapePath({ tool, points }: Shape, width: number, height: number): string {
  const px = points.map(([x, y]) => [Math.round(x * width * 10) / 10, Math.round(y * height * 10) / 10]);
  const [[ax, ay]] = px;
  const [bx, by] = px[px.length - 1];
  if (tool === "box") return `M${ax} ${ay}H${bx}V${by}H${ax}Z`;
  const line = `M${px.map((one) => one.join(" ")).join("L")}`;
  if (tool !== "arrow") return line;
  const angle = Math.atan2(by - ay, bx - ax);
  const wing = (turn: number) => [bx - HEAD * width * Math.cos(angle + turn), by - HEAD * width * Math.sin(angle + turn)].map((value) => Math.round(value * 10) / 10).join(" ");
  return `${line}M${wing(0.5)}L${bx} ${by}L${wing(-0.5)}`;
}

export const strokeWidth = (width: number) => Math.max(1.5, width * STROKE);

/** For the picture Claude gets. */
export function drawingSvg(drawing: Drawing, width: number, height: number): string {
  const stroke = strokeWidth(width);
  const paths = drawing.map((shape) => {
    const path = shapePath(shape, width, height);
    return `<path d="${path}" stroke="${DRAW_EDGE.colour}" stroke-opacity="${DRAW_EDGE.opacity}" stroke-width="${stroke * DRAW_EDGE.times}"/><path d="${path}" stroke="${DRAW_COLOURS[shape.colour]}" stroke-width="${stroke}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</svg>`;
}
