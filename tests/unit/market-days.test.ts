import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/day";
import { marketClosed, nextMarketDay } from "@/lib/market-days";

function holidays(year: number): string[] {
  const found: string[] = [];
  for (let day = `${year}-01-01`; day.startsWith(String(year)); day = addDays(day, 1)) {
    const closed = marketClosed(day);
    if (closed?.why === "holiday") found.push(`${day} ${closed.name}`);
  }
  return found;
}

describe("the days the market is closed", () => {
  it("knows the US bank holidays of a year, and Good Friday", () => {
    expect(holidays(2026)).toEqual([
      "2026-01-01 New Year’s Day",
      "2026-01-19 Martin Luther King Jr. Day",
      "2026-02-16 Presidents’ Day",
      "2026-04-03 Good Friday",
      "2026-05-25 Memorial Day",
      "2026-06-19 Juneteenth",
      // The 4th is a Saturday.
      "2026-07-03 Independence Day",
      "2026-09-07 Labor Day",
      "2026-10-12 Columbus Day",
      "2026-11-11 Veterans Day",
      "2026-11-26 Thanksgiving",
      "2026-12-25 Christmas Day",
    ]);
  });

  it("moves one on a Sunday to the Monday, and leaves New Year on a Saturday alone", () => {
    expect(marketClosed("2027-07-05")?.name).toBe("Independence Day");
    expect(marketClosed("2023-01-02")?.name).toBe("New Year’s Day");
    expect(marketClosed("2027-12-24")?.name).toBe("Christmas Day");
    expect(marketClosed("2027-12-31")).toBeNull();
  });

  it("has Good Friday right in other years", () => {
    expect(["2024-03-29", "2025-04-18", "2027-03-26", "2028-04-14", "2030-04-19"].map((day) => marketClosed(day)?.name)).toEqual(Array(5).fill("Good Friday"));
  });

  it("is closed at the weekend and says when it opens again", () => {
    expect(marketClosed("2026-12-26")).toEqual({ why: "weekend", name: "Weekend" });
    expect(marketClosed("2026-12-24")).toBeNull();
    expect(nextMarketDay("2026-12-24")).toBe("2026-12-28");
    expect(nextMarketDay("2026-12-31")).toBe("2027-01-04");
  });
});
