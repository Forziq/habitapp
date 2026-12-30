import { describe, expect, it } from "vitest";
import { repeatingPayments, type Payment } from "@/lib/repeats";

const TODAY = "2026-12-30";
const paid = (name: string, amountMinor: number, ...dates: string[]): Payment[] => dates.map((date) => ({ name, amountMinor, currency: "EUR", date, listId: 1 }));
const found = (payments: Payment[], today = TODAY) => repeatingPayments(payments, today).map(({ name, amountMinor, times, date, nextRenewal }) => [name, amountMinor, times, date, nextRenewal]);

describe("payments that come back", () => {
  it("finds Egor's three, two of them by the same name", () => {
    const payments = [
      ...paid("Claude", 2214, "2026-08-15", "2026-09-20", "2026-10-20", "2026-11-20", "2026-12-20"),
      ...paid("Claude", 615, "2026-08-20"),
      ...paid("Apple", 299, "2026-08-18", "2026-09-18", "2026-10-18", "2026-11-18", "2026-12-18"),
      ...paid("Apple", 399, "2026-08-05", "2026-09-05", "2026-10-09", "2026-11-05", "2026-12-05"),
      ...paid("Apple", 847, "2026-10-18"),
      ...paid("Apple", 99, "2026-08-14"),
    ];
    expect(found(payments)).toEqual([
      ["Claude", 2214, 4, "2026-12-20", "2027-01-20"],
      ["Apple", 399, 5, "2026-12-05", "2027-01-05"],
      ["Apple", 299, 5, "2026-12-18", "2027-01-18"],
    ]);
  });

  it("takes a price that went up a little, and the usual day when the bank was late", () => {
    const payments = [...paid("Gym", 3000, "2026-10-05", "2026-11-05"), ...paid("gym ", 3200, "2026-12-07")];
    expect(found(payments)).toEqual([["gym", 3200, 3, "2026-12-07", "2027-01-05"]]);
  });

  it("leaves out what came twice, comes every week, has no name, or has stopped", () => {
    expect(found(paid("Phone", 2000, "2026-11-12", "2026-12-12"))).toEqual([]);
    expect(found(paid("Lunch", 850, "2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22", "2026-11-24", "2026-11-17", "2026-11-10"))).toEqual([]);
    expect(found(paid("", 2000, "2026-10-12", "2026-11-12", "2026-12-12"))).toEqual([]);
    expect(found(paid("Old", 2000, "2026-07-12", "2026-08-12", "2026-09-12"))).toEqual([]);
  });

  it("never gives a renewal that is written down already or in the past", () => {
    const monthly = paid("Claude", 2214, "2026-09-20", "2026-10-20", "2026-11-20");
    expect(found(monthly, "2026-12-20")[0][4]).toBe("2026-12-20");
    expect(found(monthly, "2026-12-21")[0][4]).toBe("2027-01-20");
    expect(found([...monthly, ...paid("Claude", 2214, "2026-12-20")], "2026-12-20")[0][4]).toBe("2027-01-20");
  });
});
