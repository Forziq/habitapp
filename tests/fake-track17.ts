// 17TRACK, made up: what a parcel is doing is told from the start of its number. It keeps nothing, like the other fakes.
type Item = { number: string; carrier?: number };
const HOUR = 3_600_000;
const COURIER = { key: 100142, name: "DPD (IE)", alias: "DPD (IE)", tel: null, homepage: "https://dpd.ie/", country: "IE" };

const KINDS: Record<string, { status: string; sub: string; text: string; days?: number }> = {
  OUT: { status: "OutForDelivery", sub: "OutForDelivery_Other", text: "Out for delivery" },
  COLLECT: { status: "AvailableForPickup", sub: "AvailableForPickup_Other", text: "Ready to collect at the parcel shop" },
  LOST: { status: "Exception", sub: "Exception_Lost", text: "We can't find your parcel" },
  DONE: { status: "Delivered", sub: "Delivered_Other", text: "Delivered, left with a neighbour" },
  MOVING: { status: "InTransit", sub: "InTransit_Departure", text: "Left the depot", days: 2 },
};
const kindOf = (number: string) => KINDS[Object.keys(KINDS).find((start) => number.startsWith(start)) ?? "MOVING"];

export function fakeInfo(number: string, now = Date.now()) {
  const { status, sub, text, days } = kindOf(number);
  const event = (hoursAgo: number, description: string, location: string) => ({ time_iso: new Date(now - hoursAgo * HOUR).toISOString(), time_utc: new Date(now - hoursAgo * HOUR).toISOString(), description, description_translation: { lang: "en", description }, location, stage: null, sub_status: null });
  const day = (from: number) => new Date(now + from * 24 * HOUR).toISOString();
  return {
    latest_status: { status, sub_status: sub, sub_status_descr: null },
    latest_event: event(0.02, text, "Dublin, IE"),
    time_metrics: { days_of_transit: 3, estimated_delivery_date: days ? { source: "Official", from: day(days), to: day(days) } : { source: null, from: null, to: null } },
    tracking: { providers: [{ provider: COURIER, latest_sync_status: "Success", events: [event(0.02, text, "Dublin, IE"), event(30, "Arrived at the depot", "Athlone, IE"), event(70, "Collected from the sender", "Rotterdam, NL")] }] },
  };
}

/** Null: another address. */
export function fakeTrack17(url: URL, body: unknown): object | null {
  const method = url.pathname.match(/^\/track\/v2\.4\/(\w+)$/)?.[1];
  if (!method) return null;
  if (method === "getquota") return { code: 0, data: { quota_total: 200, quota_used: 12, quota_remain: 188, today_used: 1, max_track_daily: 1000 } };
  const items = body as Item[];
  const reject = ({ number, carrier }: Item) => {
    if (method !== "register") return null;
    if (number.startsWith("WHOSE") && !carrier) return { code: -18019903, message: "The carrier cannot be detected." };
    return number.startsWith("NONELEFT") ? { code: -18019908, message: "Your quotas have run out." } : null;
  };
  const accepted = items.filter((item) => !reject(item));
  return {
    code: 0,
    data: {
      accepted: accepted.map(({ number, carrier = COURIER.key }) => ({ number, carrier, ...(method === "register" ? { origin: 1 } : method === "gettrackinfo" ? { track_info: fakeInfo(number) } : {}) })),
      rejected: items.filter(reject).map((item) => ({ number: item.number, carrier: item.carrier ?? 0, error: reject(item) })),
    },
  };
}
