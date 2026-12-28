// Parcels on their way: a courier's status in plain words, when one comes, and which news is worth a notification.
import { dayMonth, instantParts, relativeDay } from "./dates";
import type { DueNotification } from "./notifications";

export const PARCEL_STATUSES = ["waiting", "label", "transit", "customs", "customs_info", "out", "collect", "failed", "problem", "silent", "delivered"] as const;
export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

/** none: no number. queued: 17TRACK hasn't been told yet. on: it follows it. stopped: it doesn't, or not any more. */
export const PARCEL_TRACKING = ["none", "queued", "on", "stopped"] as const;
export type ParcelTracking = (typeof PARCEL_TRACKING)[number];

/** Why 17TRACK doesn't follow one with a number. courier: it can't tell whose it is. quota: the free ones are used up. */
export const PARCEL_ISSUES = ["courier", "quota", "number"] as const;
export type ParcelIssue = (typeof PARCEL_ISSUES)[number];

export type ParcelEvent = { /** ISO, or null when the courier gave no time. */ at: string | null; text: string; place: string | null };

export const PARCEL_WORDS: Record<ParcelStatus, string> = {
  waiting: "Waiting for the courier",
  label: "Label made",
  transit: "In transit",
  customs: "In customs",
  customs_info: "Customs needs something from you",
  out: "Out for delivery",
  collect: "Ready to collect",
  failed: "Delivery failed",
  problem: "Problem",
  silent: "No news for a long time",
  delivered: "Delivered",
};

/** Nobody reports on one without a number, so it's simply on its way. */
const isUnreported = ({ status, tracking }: { status: ParcelStatus; tracking: ParcelTracking }): boolean => status === "waiting" && (tracking === "none" || tracking === "stopped");

/** How far along it is, in four steps. */
export const STAGES = ["Label made", "On its way", "Out for delivery", "Here"] as const;
export function stageOf({ status, tracking }: { status: ParcelStatus; tracking: ParcelTracking }): number {
  if (status === "waiting" || status === "label") return isUnreported({ status, tracking }) ? 1 : 0;
  if (status === "delivered") return 3;
  return status === "out" || status === "collect" || status === "failed" ? 2 : 1;
}

/** Its status in words. */
export const statusWords = (parcel: { status: ParcelStatus; tracking: ParcelTracking }): string => (isUnreported(parcel) ? "On its way" : PARCEL_WORDS[parcel.status]);

export const NUMBER_RE = /^[A-Z0-9-]{5,50}$/;

/** As the courier has it, however it was pasted. */
export const tidyNumber = (text: string): string => text.replace(/\s+/g, "").toUpperCase();

/** 17TRACK's status and sub-status as one of ours. */
export function statusFrom(status: string, subStatus: string | null): ParcelStatus {
  switch (status) {
    case "NotFound":
      return "waiting";
    case "InfoReceived":
      return "label";
    case "OutForDelivery":
      return "out";
    case "AvailableForPickup":
      return "collect";
    case "DeliveryFailure":
      return "failed";
    case "Exception":
      return "problem";
    case "Expired":
      return "silent";
    case "Delivered":
      return "delivered";
    default:
      if (subStatus === "InTransit_CustomsRequiringInformation") return "customs_info";
      return subStatus === "InTransit_CustomsProcessing" ? "customs" : "transit";
  }
}

const REASONS: Record<string, string> = {
  DeliveryFailure_NoBody: "Nobody was in",
  DeliveryFailure_Security: "Held for a security check",
  DeliveryFailure_Rejected: "It was refused at the door",
  DeliveryFailure_InvalidAddress: "The address is wrong",
  Exception_Returning: "On its way back to the sender",
  Exception_Returned: "Back with the sender",
  Exception_NoBody: "Nobody was in",
  Exception_Security: "Held for a security check",
  Exception_Damage: "It’s damaged",
  Exception_Rejected: "It was refused at the door",
  Exception_Delayed: "It’s delayed",
  Exception_Lost: "The courier has lost it",
  Exception_Destroyed: "It was destroyed",
  Exception_Cancel: "The shipment was cancelled",
};

/** null: the courier didn't say. */
export const problemReason = (subStatus: string | null): string | null => (subStatus && REASONS[subStatus]) || null;

const NEEDS_HIM: ParcelStatus[] = ["collect", "failed", "problem", "customs_info"];
/** Nothing happens until he does something. */
export const needsHim = (status: ParcelStatus): boolean => NEEDS_HIM.includes(status);

export type ParcelDates = {
  status: ParcelStatus;
  /** The courier's estimate. */
  expectedFrom: string | null;
  expectedTo: string | null;
  /** The day he typed in, until the courier gives a new estimate. */
  ownDate: string | null;
};

export function arrivesOn({ ownDate, expectedFrom, expectedTo }: Omit<ParcelDates, "status">): { from: string; to: string } | null {
  if (ownDate) return { from: ownDate, to: ownDate };
  const from = expectedFrom ?? expectedTo;
  return from ? { from, to: expectedTo ?? from } : null;
}

/** "Today", "Wed 30 Dec", "29–31 Dec", "By tomorrow" or "Was due 26 Dec". null: nobody knows, or it's here. */
export function whenText(parcel: ParcelDates, today: string): string | null {
  if (parcel.status === "delivered") return null;
  if (parcel.status === "out") return "Today";
  const due = arrivesOn(parcel);
  if (!due) return null;
  const { from, to } = due;
  if (to < today) return `Was due ${dayMonth(to)}`;
  if (from === to) return relativeDay(from, today);
  if (from <= today) return to === today ? "Today" : `By ${relativeDay(to, today).replace("Tomorrow", "tomorrow")}`;
  return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${dayMonth(to)}` : `${dayMonth(from)}–${dayMonth(to)}`;
}

/** Whether Today shows it. */
export function isDueToday(parcel: ParcelDates, today: string): boolean {
  if (parcel.status === "out" || parcel.status === "collect") return true;
  const due = parcel.status === "delivered" ? null : arrivesOn(parcel);
  return due !== null && due.from <= today && today <= due.to;
}

const rank = (parcel: ParcelDates): number => (needsHim(parcel.status) ? 0 : parcel.status === "out" ? 1 : arrivesOn(parcel) ? 2 : 3);

/** Those that need him, then what's out for delivery, then the soonest, then those without a day. */
export function byUrgency(a: ParcelDates, b: ParcelDates): number {
  return rank(a) - rank(b) || (arrivesOn(a)?.from ?? "").localeCompare(arrivesOn(b)?.from ?? "") || (arrivesOn(a)?.to ?? "").localeCompare(arrivesOn(b)?.to ?? "");
}

// Notifications ------------------------------------------------------------------------------

/** Nothing about a parcel is sent at night. */
const FROM = "08:00";
const UNTIL = "22:00";
/** News older than this is left alone, e.g. after the notifications were off for a while. */
const NEWS_MS = 24 * 3_600_000;

export type NewsParcel = { id: number; name: string; courier: string; status: ParcelStatus; subStatus: string | null; /** When the app learnt of it. */ statusAt: Date; /** The courier's latest event. */ eventAt: string | null };

const TITLES: Partial<Record<ParcelStatus, (name: string) => string>> = {
  out: (name) => `${name} is out for delivery`,
  collect: (name) => `${name} is ready to collect`,
  failed: (name) => `${name} couldn’t be delivered`,
  customs_info: (name) => `Customs needs something for ${name}`,
  problem: (name) => `There’s a problem with ${name}`,
};

/** What to send about a parcel now, or null. The key lets each status through once. */
export function parcelNews({ id, name, courier, status, subStatus, statusAt, eventAt }: NewsParcel, now: Date): DueNotification | null {
  const title = TITLES[status];
  if (!title || now.getTime() - statusAt.getTime() > NEWS_MS) return null;
  const clock = instantParts(now.toISOString());
  if (clock.time < FROM || clock.time >= UNTIL) return null;
  const event = eventAt ? instantParts(eventAt) : null;
  // Checked every few hours only: by the time it's known the van may have been and gone.
  if (status === "out" && event?.date !== clock.date) return null;
  const said = `${courier || "The courier"} said so${event ? ` ${event.date === clock.date ? "today" : `on ${dayMonth(event.date)}`} at ${event.time}` : ""}.`;
  const reason = problemReason(subStatus);
  return { key: `parcel:${id}:${status}`, title: title(name), body: reason ? `${reason}. ${said}` : said, url: `/track/parcels/${id}`, essential: needsHim(status) };
}
