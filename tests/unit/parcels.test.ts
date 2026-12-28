import { describe, expect, it } from "vitest";
import { arrivesOn, byUrgency, isDueToday, parcelNews, problemReason, stageOf, statusFrom, statusWords, tidyNumber, whenText, type NewsParcel, type ParcelDates, type ParcelStatus } from "@/lib/parcels";

const TODAY = "2026-12-28";
const dates = (over: Partial<ParcelDates> = {}): ParcelDates => ({ status: "transit", expectedFrom: null, expectedTo: null, ownDate: null, ...over });

describe("a courier's status in plain words", () => {
  it("covers each one 17TRACK has", () => {
    const table: [string, string | null, ParcelStatus][] = [
      ["NotFound", "NotFound_Other", "waiting"],
      ["InfoReceived", "InfoReceived", "label"],
      ["InTransit", "InTransit_Departure", "transit"],
      ["InTransit", "InTransit_CustomsProcessing", "customs"],
      ["InTransit", "InTransit_CustomsReleased", "transit"],
      ["InTransit", "InTransit_CustomsRequiringInformation", "customs_info"],
      ["OutForDelivery", "OutForDelivery_Other", "out"],
      ["AvailableForPickup", "AvailableForPickup_Other", "collect"],
      ["DeliveryFailure", "DeliveryFailure_NoBody", "failed"],
      ["Exception", "Exception_Delayed", "problem"],
      ["Expired", "Expired_Other", "silent"],
      ["Delivered", "Delivered_Other", "delivered"],
    ];
    for (const [status, sub, ours] of table) expect(statusFrom(status, sub), `${status} ${sub}`).toBe(ours);
    // One they add later is on its way until we know better.
    expect(statusFrom("SomethingNew", null)).toBe("transit");
  });

  it("says what the problem is, when it's known", () => {
    expect(problemReason("Exception_Returning")).toBe("On its way back to the sender");
    expect(problemReason("DeliveryFailure_NoBody")).toBe("Nobody was in");
    expect(problemReason("Exception_Other")).toBeNull();
    expect(problemReason(null)).toBeNull();
  });
});

describe("one nobody reports on", () => {
  it("is on its way, not waiting for a courier", () => {
    for (const tracking of ["none", "stopped"] as const) expect([statusWords({ status: "waiting", tracking }), stageOf({ status: "waiting", tracking })]).toEqual(["On its way", 1]);
    expect([statusWords({ status: "waiting", tracking: "on" }), stageOf({ status: "waiting", tracking: "on" })]).toEqual(["Waiting for the courier", 0]);
    expect(stageOf({ status: "delivered", tracking: "none" })).toBe(3);
  });
});

describe("a tracking number", () => {
  it("is tidied, however it was pasted", () => {
    expect(tidyNumber(" rr 1234 5678 9ie\n")).toBe("RR123456789IE");
    expect(tidyNumber("1z-999-aa1")).toBe("1Z-999-AA1");
  });
});

describe("when it comes", () => {
  it("is his own date before the courier's", () => {
    expect(arrivesOn(dates({ expectedFrom: "2026-12-30", expectedTo: "2026-12-31" }))).toEqual({ from: "2026-12-30", to: "2026-12-31" });
    expect(arrivesOn(dates({ expectedFrom: "2026-12-30", expectedTo: "2026-12-31", ownDate: "2027-01-02" }))).toEqual({ from: "2027-01-02", to: "2027-01-02" });
    expect(arrivesOn(dates())).toBeNull();
  });

  it("reads as a day, a span or a day that has gone", () => {
    expect(whenText(dates({ ownDate: TODAY }), TODAY)).toBe("Today");
    expect(whenText(dates({ ownDate: "2026-12-29" }), TODAY)).toBe("Tomorrow");
    expect(whenText(dates({ ownDate: "2026-12-30" }), TODAY)).toBe("Wed 30 Dec");
    expect(whenText(dates({ expectedFrom: "2026-12-29", expectedTo: "2026-12-31" }), TODAY)).toBe("29–31 Dec");
    expect(whenText(dates({ expectedFrom: "2026-12-30", expectedTo: "2027-01-02" }), TODAY)).toBe("30 Dec–2 Jan");
    // It could be any day from now on.
    expect(whenText(dates({ expectedFrom: "2026-12-27", expectedTo: "2026-12-29" }), TODAY)).toBe("By tomorrow");
    expect(whenText(dates({ ownDate: "2026-12-26" }), TODAY)).toBe("Was due 26 Dec");
    expect(whenText(dates(), TODAY)).toBeNull();
    expect(whenText(dates({ status: "out" }), TODAY)).toBe("Today");
    expect(whenText(dates({ status: "delivered", ownDate: TODAY }), TODAY)).toBeNull();
  });

  it("is on Today when it's out, ready to collect or expected", () => {
    expect(isDueToday(dates({ status: "out" }), TODAY)).toBe(true);
    expect(isDueToday(dates({ status: "collect" }), TODAY)).toBe(true);
    expect(isDueToday(dates({ expectedFrom: "2026-12-27", expectedTo: "2026-12-29" }), TODAY)).toBe(true);
    expect(isDueToday(dates({ ownDate: "2026-12-29" }), TODAY)).toBe(false);
    expect(isDueToday(dates({ status: "delivered", ownDate: TODAY }), TODAY)).toBe(false);
  });

  it("orders them: needs him, out, by date, no date", () => {
    const rows = [
      { id: 1, ...dates() },
      { id: 2, ...dates({ ownDate: "2027-01-02" }) },
      { id: 3, ...dates({ status: "out" }) },
      { id: 4, ...dates({ expectedFrom: "2026-12-29", expectedTo: "2027-01-05" }) },
      { id: 5, ...dates({ status: "collect" }) },
    ];
    expect(rows.sort(byUrgency).map(({ id }) => id)).toEqual([5, 3, 4, 2, 1]);
  });
});

describe("what is worth a notification", () => {
  const at = (iso: string) => new Date(iso);
  const parcel = (over: Partial<NewsParcel> = {}): NewsParcel => ({ id: 7, name: "Running shoes", courier: "DPD (IE)", status: "out", subStatus: "OutForDelivery_Other", statusAt: at("2026-12-28T09:00:00Z"), eventAt: "2026-12-28T07:40:00Z", ...over });
  const noon = at("2026-12-28T12:00:00Z");

  it("says why it came", () => {
    expect(parcelNews(parcel(), noon)).toEqual({ key: "parcel:7:out", title: "Running shoes is out for delivery", body: "DPD (IE) said so today at 07:40.", url: "/track/parcels/7", essential: false });
    expect(parcelNews(parcel({ status: "collect" }), noon)).toMatchObject({ key: "parcel:7:collect", title: "Running shoes is ready to collect", essential: true });
    expect(parcelNews(parcel({ status: "failed", subStatus: "DeliveryFailure_NoBody" }), noon)).toMatchObject({ title: "Running shoes couldn’t be delivered", body: "Nobody was in. DPD (IE) said so today at 07:40.", essential: true });
    expect(parcelNews(parcel({ status: "problem", subStatus: "Exception_Lost", courier: "" }), noon)).toMatchObject({ title: "There’s a problem with Running shoes", body: "The courier has lost it. The courier said so today at 07:40." });
  });

  it("is nothing for a parcel that's simply on its way or here", () => {
    for (const status of ["waiting", "label", "transit", "customs", "silent", "delivered"] as const) expect(parcelNews(parcel({ status }), noon)).toBeNull();
  });

  it("waits for the morning, and lets old news go", () => {
    expect(parcelNews(parcel({ status: "collect" }), at("2026-12-28T22:00:00Z"))).toBeNull();
    expect(parcelNews(parcel({ status: "collect" }), at("2026-12-29T07:59:00Z"))).toBeNull();
    expect(parcelNews(parcel({ status: "collect" }), at("2026-12-29T08:00:00Z"))).not.toBeNull();
    expect(parcelNews(parcel({ status: "collect" }), at("2026-12-30T12:00:00Z"))).toBeNull();
  });

  it("doesn't say a parcel is out when it was yesterday", () => {
    expect(parcelNews(parcel({ eventAt: "2026-12-27T07:40:00Z" }), noon)).toBeNull();
    expect(parcelNews(parcel({ eventAt: null }), noon)).toBeNull();
  });
});
