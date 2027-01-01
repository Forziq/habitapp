import { describe, expect, it } from "vitest";
import { reminderLength, reminderUnit } from "@/lib/task-reminders";

describe("how long before", () => {
  it("is said in the largest unit that fits", () => {
    expect([0, 20, 90, 60, 180, 1440, 10_080].map(reminderLength)).toEqual(["0 min", "20 min", "90 min", "1 hour", "3 hours", "1 day", "7 days"]);
    expect([45, 120, 2880].map(reminderUnit)).toEqual(["minutes", "hours", "days"]);
  });
});
