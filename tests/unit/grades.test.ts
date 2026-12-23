import { describe, expect, it } from "vitest";
import { bandOf, formatPercent, gradeSummary, parsePercent } from "@/lib/grades";

const at = (weight: number, mark: number | null) => ({ weight: weight * 100, mark: mark === null ? null : mark * 100 });

describe("gradeSummary", () => {
  it("averages by weight, over what's marked", () => {
    expect(gradeSummary([at(20, 80), at(20, 50), at(60, null)], 60_00)).toMatchObject({ average: 65_00, earned: 26_00, marked: 40_00, planned: 100_00, left: 60_00, best: 86_00 });
  });
  it("says what the exam needs, rounded up so that it's enough", () => {
    // 60 − 26 = 34 points from 60% of the module: 56.67%.
    expect(gradeSummary([at(20, 80), at(20, 50), at(60, null)], 60_00)).toMatchObject({ needed: 56_70, state: "open" });
    expect(gradeSummary([at(50, 60), at(50, null)], 60_00).needed).toBe(60_00);
  });
  it("counts weight that hasn't been added yet as still to come", () => {
    expect(gradeSummary([at(40, 65)], 60_00)).toMatchObject({ planned: 40_00, left: 60_00, needed: 56_70 });
  });
  it("knows when the target is safe, out of reach, made or missed", () => {
    expect(gradeSummary([at(60, 90), at(40, null)], 50_00)).toMatchObject({ needed: 0, state: "secured" });
    expect(gradeSummary([at(60, 30), at(40, null)], 70_00)).toMatchObject({ needed: 130_00, best: 58_00, state: "out_of_reach" });
    expect(gradeSummary([at(40, 0), at(60, null)], 60_00)).toMatchObject({ needed: 100_00, state: "open" });
    expect(gradeSummary([at(40, 70), at(60, 70)], 70_00)).toMatchObject({ needed: null, average: 70_00, state: "reached" });
    expect(gradeSummary([at(100, 69.9)], 70_00).state).toBe("missed");
  });
  it("without a mark the target itself is needed", () => {
    expect(gradeSummary([], 40_00)).toEqual({ marked: 0, planned: 0, average: null, earned: 0, best: 100_00, left: 100_00, needed: 40_00, state: "nothing_yet" });
  });
});

describe("percentages", () => {
  it("reads a percent or a mark out of something", () => {
    expect(["68", "67,5 %", "34/50", " 7 / 9 ", "0", "100"].map(parsePercent)).toEqual([68_00, 67_50, 68_00, 77_78, 0, 100_00]);
    expect(["", "abc", "101", "-1", "60/50", "5/0", "1/2/3", "5/"].map(parsePercent)).toEqual(Array(8).fill(null));
  });
  it("shows one decimal at most, and names the bands", () => {
    expect([62_50, 60_00, 66_67].map(formatPercent)).toEqual(["62.5%", "60%", "66.7%"]);
    expect([bandOf(60_00), bandOf(55_00)]).toEqual(["2.1", null]);
  });
});
