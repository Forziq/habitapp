import { expect, it } from "vitest";
import { attemptsLeft, clearFailures, lockedForMinutes, recordFailure } from "@/server/auth/rate-limit";

it("counts down the tries, locks for 15 minutes and starts again", () => {
  const ip = "198.51.100.7";
  const start = Date.parse("2026-12-13T12:00:00Z");
  for (const left of [4, 3, 2, 1, 0]) {
    expect(lockedForMinutes(ip, start)).toBe(0);
    recordFailure(ip, start);
    expect(attemptsLeft(ip, start)).toBe(left);
  }
  expect(lockedForMinutes(ip, start)).toBe(15);
  expect(lockedForMinutes(ip, start + 15 * 60_000)).toBe(0);
  expect(attemptsLeft(ip, start + 15 * 60_000)).toBe(5);

  recordFailure(ip, start + 15 * 60_000);
  clearFailures(ip);
  expect(attemptsLeft(ip, start + 15 * 60_000)).toBe(5);
});
