import { describe, expect, it } from "vitest";
import { addMonths, currencySymbol, formatEntry, formatMoney, isMonth, mainCurrency, monthRange, monthWeeks, renewalAfter, splitCents } from "@/lib/money";
import { dueNotifications, withinSoftCap, type NotificationSettings } from "@/lib/notifications";

describe("amounts", () => {
  it("are written with their currency and a real minus", () => {
    expect(formatMoney(2340, "EUR")).toBe("€23.40");
    expect(formatMoney(-123456, "USD")).toBe("−$1,234.56");
    expect(formatEntry("income", 32000, "EUR")).toBe("+€320.00");
    expect(formatEntry("expense", 500, "GBP")).toBe("£5.00");
    expect(splitCents("−€1,412.35")).toEqual(["−€1,412", ".35"]);
    expect(["EUR", "USD", "GBP"].map(currencySymbol)).toEqual(["€", "$", "£"]);
  });

  it("add up in euro when there is any, else in the largest currency", () => {
    expect(mainCurrency([])).toBe("EUR");
    expect(mainCurrency([{ currency: "USD", expense: 9000, income: 0 }, { currency: "EUR", expense: 1, income: 0 }])).toBe("EUR");
    expect(mainCurrency([{ currency: "USD", expense: 100, income: 0 }, { currency: "GBP", expense: 0, income: 200 }])).toBe("GBP");
  });
});

describe("months", () => {
  it("go over the end of a year", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-05", -17)).toBe("2024-12");
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(["2026-12", "2026-13", "26-12", undefined].map((value) => isMonth(value))).toEqual([true, false, false, false]);
  });

  it("split into weeks cut off at the month", () => {
    // 1 December 2026 is a Tuesday.
    expect(monthWeeks("2026-12", "monday")).toEqual([
      { from: "2026-12-01", to: "2026-12-06" },
      { from: "2026-12-07", to: "2026-12-13" },
      { from: "2026-12-14", to: "2026-12-20" },
      { from: "2026-12-21", to: "2026-12-27" },
      { from: "2026-12-28", to: "2026-12-31" },
    ]);
    expect(monthWeeks("2026-12", "sunday")[0]).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });
});

describe("renewals", () => {
  it("keep their day of the month through short months and leap years", () => {
    expect(renewalAfter("2027-01-31", "monthly", 31)).toBe("2027-02-28");
    expect(renewalAfter("2027-02-28", "monthly", 31)).toBe("2027-03-31");
    expect(renewalAfter("2026-11-30", "quarterly", 30)).toBe("2027-02-28");
    expect(renewalAfter("2028-02-29", "yearly", 29)).toBe("2029-02-28");
    expect(renewalAfter("2031-02-28", "yearly", 29)).toBe("2032-02-29");
    expect(renewalAfter("2026-12-28", "weekly", 28)).toBe("2027-01-04");
  });
});

describe("the renewal reminder", () => {
  const settings = { dayEndHour: 4, morningOn: false, eveningOn: false, streakAlertOn: false, windDownOn: false } as NotificationSettings;
  const netflix = { name: "Netflix", amountMinor: 1299, currency: "EUR", nextRenewal: "2026-12-24" };
  const due = (now: string, renewals = [netflix]) => dueNotifications({ now: new Date(now), settings, habits: [], tasks: [], renewals });

  it("goes out once, two days before at 09:00, and says why", () => {
    expect(due("2026-12-22T09:00:00Z")).toEqual([
      { key: "renewal:2026-12-24", title: "Netflix renews in 2 days", body: "Netflix €12.99, on Thu 24 Dec. You asked to know before it renews.", url: "/track/money/subscriptions", essential: false },
    ]);
    expect(due("2026-12-22T08:59:00Z")).toEqual([]);
    expect(due("2026-12-21T09:00:00Z")).toEqual([]);
    expect(due("2026-12-23T09:00:00Z")).toEqual([]);
  });

  it("is one notification for the day and counts towards the soft cap", () => {
    const both = due("2026-12-22T09:05:00Z", [netflix, { name: "Charts", amountMinor: 1495, currency: "USD", nextRenewal: "2026-12-24" }]);
    expect(both).toMatchObject([{ title: "2 subscriptions renew in 2 days", body: "Netflix €12.99, Charts $14.95, on Thu 24 Dec. You asked to know before they renew." }]);
    expect(withinSoftCap(both, 3)).toEqual([]);
  });
});
