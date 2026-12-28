import { describe, expect, it } from "vitest";
import { positionOfCapture, recapIsNewer } from "@/lib/extension/captures";

describe("a capture", () => {
  const at = (seconds: number) => new Date(Date.UTC(2026, 0, 5, 10) + seconds * 1000);

  it("belongs to the nearest buy from 30 seconds before the click to 5 minutes after", () => {
    const pick = (...buys: [string, number][]) => positionOfCapture(at(0), buys.map(([positionKey, seconds]) => ({ positionKey, buys: [at(seconds)] })));
    expect(pick(["a", 20], ["b", 4])).toBe("b");
    expect(pick(["a", -30])).toBe("a");
    expect(pick(["a", 300])).toBe("a");
    expect(pick(["a", -31], ["b", 301])).toBeNull();
    expect(pick(["a", 5], ["b", -5])).toBe("b");
    expect(pick(["b", 5], ["a", 5])).toBe("a");
  });

  it("takes a better recap and never a worse one", () => {
    expect(recapIsNewer(null, { sizeSol: 1 })).toBe(true);
    expect(recapIsNewer(null, { sizeSol: null, warningsAtBuy: [] })).toBe(false);
    expect(recapIsNewer({ sizeSol: 1, heldMs: 5 }, { closedAt: "2026-01-05T10:00:00Z" })).toBe(true);
    expect(recapIsNewer({ closedAt: "2026-01-05T10:00:00Z" }, { sizeSol: 1, heldMs: 5 })).toBe(false);
    expect(recapIsNewer({ sizeSol: 1 }, { sizeSol: 2 })).toBe(false);
  });
});
