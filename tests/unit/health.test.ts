import { describe, expect, it } from "vitest";
import { healthGoal, healthMayChange, healthValue, type HealthRule } from "@/lib/health";
import { nameKey } from "@/server/services/shortcuts";

const walk: HealthRule = { type: "check", target: 1, healthMetric: "steps", healthThreshold: 8000 };

describe("healthValue", () => {
  it("is done at the threshold, 0 below it and null when the metric wasn't sent", () => {
    expect(healthValue(walk, { steps: 8000 })).toBe(1);
    expect(healthValue(walk, { steps: 7999.6 })).toBe(1);
    expect(healthValue(walk, { steps: 7999.4 })).toBe(0);
    expect(healthValue(walk, { sleepMinutes: 500 })).toBeNull();
  });

  it("gives count and timed habits their whole target", () => {
    expect(healthValue({ ...walk, type: "count", target: 3 }, { steps: 9000 })).toBe(3);
    expect(healthValue({ type: "duration", target: 10, healthMetric: "mindfulMinutes", healthThreshold: 10 }, { mindfulMinutes: 25 })).toBe(10);
  });

  it("ignores unlinked and quit habits", () => {
    expect(healthValue({ ...walk, healthMetric: null }, { steps: 9000 })).toBeNull();
    expect(healthValue({ ...walk, type: "quit" }, { steps: 9000 })).toBeNull();
  });
});

describe("healthMayChange", () => {
  const row = (source: "manual" | "health", value: number, status: "done" | "skipped" = "done", note = "") => ({ source, value, status, note });
  it("changes empty days and its own ticks, never what the user set", () => {
    expect(healthMayChange(undefined)).toBe(true);
    expect(healthMayChange(row("health", 1))).toBe(true);
    expect(healthMayChange(row("manual", 0, "done", "Rainy"))).toBe(true);
    expect(healthMayChange(row("manual", 2))).toBe(false);
    expect(healthMayChange(row("manual", 0, "skipped"))).toBe(false);
    expect(healthMayChange(row("manual", 0))).toBe(false);
  });
});

describe("healthGoal and nameKey", () => {
  it("reads well", () => {
    expect(healthGoal("steps", 10_000)).toBe("10,000 steps");
    expect(healthGoal("sleepMinutes", 420)).toBe("420 min asleep");
    expect(nameKey("☕️  Café — Time!")).toBe("cafe time");
    expect(nameKey("Naïve")).toBe("naive");
  });
});
