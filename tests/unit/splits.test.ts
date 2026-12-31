import { describe, expect, it } from "vitest";
import { splitAmount, type SplitPart } from "@/lib/splits";

const percent = (name: string, value: number): SplitPart => ({ name, kind: "percent", value: value * 100 });
const fixed = (name: string, value: number): SplitPart => ({ name, kind: "fixed", value: value * 100 });
const minors = (amount: number, parts: SplitPart[]) => splitAmount(amount, parts).parts.map((part) => part.minor);

describe("splitAmount", () => {
  it("shares by percentage, and leaves what no part takes", () => {
    expect(splitAmount(120_000, [percent("Tax", 30), percent("Savings", 50)])).toEqual({
      parts: [{ name: "Tax", minor: 36_000, short: 0 }, { name: "Savings", minor: 60_000, short: 0 }],
      left: 24_000,
    });
  });

  it("takes fixed amounts first, wherever they stand, and shares the rest", () => {
    expect(minors(100_000, [percent("Spending", 60), fixed("Rent", 200), percent("Savings", 40)])).toEqual([48_000, 20_000, 32_000]);
  });

  it("fills fixed amounts in order when there isn't enough, and says what is missing", () => {
    expect(splitAmount(25_000, [fixed("Rent", 200), fixed("Savings", 100), percent("Spending", 100)])).toEqual({
      parts: [{ name: "Rent", minor: 20_000, short: 0 }, { name: "Savings", minor: 5_000, short: 5_000 }, { name: "Spending", minor: 0, short: 0 }],
      left: 0,
    });
  });

  it("gives the odd cents to the largest percentage", () => {
    expect(minors(100, [percent("A", 33), percent("B", 34), percent("C", 33)])).toEqual([33, 34, 33]);
    expect(minors(1_001, [percent("A", 25), percent("B", 50), percent("C", 25)])).toEqual([250, 501, 250]);
  });

  it("never loses or makes up a cent", () => {
    const groups = [
      [percent("A", 33.33), percent("B", 33.33), percent("C", 33.34)],
      [percent("A", 12.5), fixed("B", 7.77), percent("C", 0.01), percent("D", 61.3)],
      [fixed("A", 3)],
    ];
    for (const parts of groups) {
      for (const amount of [1, 2, 99, 777, 1_001, 123_457, 9_999_999_999]) {
        const result = splitAmount(amount, parts);
        expect(result.parts.reduce((sum, part) => sum + part.minor, result.left)).toBe(amount);
        expect(Math.min(result.left, ...result.parts.map((part) => part.minor))).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
