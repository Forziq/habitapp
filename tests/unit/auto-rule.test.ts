import { expect, it } from "vitest";
import { autoRuleWhy } from "@/lib/trading";

const sweep = { name: "Sweep" };
const marks = (...met: (boolean | null)[]) => met.map((one) => ({ met: one }));

it("says why a rule that marks itself has its result, or what it waits for", () => {
  expect(autoRuleWhy({ setup: null, conditions: [] }, null)).toBe("Waits for a setup");
  expect(autoRuleWhy({ setup: sweep, conditions: [] }, null)).toBe("“Sweep” has no conditions yet");
  expect(autoRuleWhy({ setup: sweep, conditions: marks(null, null) }, null)).toBe("Waits for the conditions");
  expect(autoRuleWhy({ setup: sweep, conditions: marks(true, true) }, "followed")).toBe("Every condition was there");
  expect(autoRuleWhy({ setup: sweep, conditions: marks(true, false) }, "broken")).toBe("1 condition was missing");
  expect(autoRuleWhy({ setup: sweep, conditions: marks(false, false, true) }, "broken")).toBe("2 conditions were missing");
});

it("says so when the setup's conditions have changed since", () => {
  expect(autoRuleWhy({ setup: sweep, conditions: marks(true, null) }, "followed")).toBe("Every condition it had then was there");
  expect(autoRuleWhy({ setup: sweep, conditions: marks(true, true) }, "broken")).toBe("A condition it had then was missing");
});
