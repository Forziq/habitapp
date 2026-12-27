import { describe, expect, it } from "vitest";
import { at, drawingSchema, drawingSvg, finished, MOST_POINTS, shapePath, simplify, type Point, type Shape } from "@/lib/drawing";

const shape = (tool: Shape["tool"], points: Point[]): Shape => ({ tool, colour: "yellow", points });

describe("a drawing", () => {
  it("keeps points inside the picture", () => {
    expect(at(-0.2, 1.4)).toEqual([0, 1]);
    expect(at(0.123456, 0.5)).toEqual([0.1235, 0.5]);
    expect(drawingSchema.safeParse([shape("line", [[0, 0], [1.2, 0]])]).success).toBe(false);
  });

  it("drops the points a freehand line can do without, and keeps its corners", () => {
    const straight = Array.from({ length: 50 }, (_, i): Point => [i / 100, i / 100]);
    expect(simplify(straight)).toEqual([[0, 0], [0.49, 0.49]]);
    expect(simplify([[0, 0], [0.2, 0], [0.4, 0], [0.4, 0.2], [0.4, 0.4]])).toEqual([[0, 0], [0.4, 0], [0.4, 0.4]]);
    const scribble = Array.from({ length: 3000 }, (_, i): Point => at(i / 3000, 0.5 + (i % 2 ? 0.2 : -0.2)));
    expect(simplify(scribble).length).toBeLessThanOrEqual(MOST_POINTS);
  });

  it("takes a tap for a slip", () => {
    expect(finished(shape("pen", [[0.5, 0.5], [0.501, 0.5]]))).toBeNull();
    expect(finished(shape("box", [[0.5, 0.5], [0.5, 0.5]]))).toBeNull();
    expect(finished(shape("line", [[0.1, 0.5], [0.9, 0.5]]))).toMatchObject({ points: [[0.1, 0.5], [0.9, 0.5]] });
  });

  it("draws each shape at the picture's size", () => {
    expect(shapePath(shape("line", [[0, 0.5], [1, 0.5]]), 800, 400)).toBe("M0 200L800 200");
    expect(shapePath(shape("box", [[0.25, 0.25], [0.5, 0.75]]), 800, 400)).toBe("M200 100H400V300H200Z");
    expect(shapePath(shape("arrow", [[0, 0.5], [1, 0.5]]), 800, 400)).toMatch(/^M0 200L800 200M[\d. ]+L800 200L[\d. ]+$/);
    expect(drawingSvg([shape("line", [[0, 0], [1, 1]])], 800, 400)).toContain('viewBox="0 0 800 400"');
  });
});
