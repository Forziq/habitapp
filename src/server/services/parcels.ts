// Parcels (Track): what's on its way to Egor, and what has come. 17TRACK follows those with a number
// (parcel-tracking.ts), and what he says goes before what the courier says.
import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { parcels, type Parcel } from "@/db/schema";
import { courierName } from "@/lib/couriers";
import { byUrgency, isDueToday, NUMBER_RE, problemReason, tidyNumber, type NewsParcel, type ParcelEvent, type ParcelIssue, type ParcelStatus, type ParcelTracking } from "@/lib/parcels";
import { conflict, invalid, notFound, parseInput } from "./errors";
import { currentDay } from "./settings";
import { calendarDate, id } from "./validation";

export type ParcelView = {
  id: number;
  name: string;
  number: string | null;
  courier: number | null;
  courierName: string;
  courierUrl: string | null;
  status: ParcelStatus;
  /** Why something is wrong, when the courier said. */
  reason: string | null;
  tracking: ParcelTracking;
  issue: ParcelIssue | null;
  expectedFrom: string | null;
  expectedTo: string | null;
  ownDate: string | null;
  events: ParcelEvent[];
  checkedAt: string | null;
  deliveredAt: string | null;
  /** Egor said it's here, so he can take that back. */
  arrivedByHand: boolean;
};

const parcelShape = {
  name: z.string().trim().min(1, "Give the parcel a name.").max(80).describe("What's in it, as Egor would say it: \"Running shoes\"."),
  number: z.string().transform(tidyNumber).refine((number) => number === "" || NUMBER_RE.test(number), "That doesn’t look like a tracking number: 5 to 50 letters, digits or dashes.").nullable().optional().describe("The tracking number. Left out or null: it's kept by hand."),
  courier: id.nullable().optional().describe("17TRACK's key for the courier. Leave it out: it's told from the number, and only needed when issue is \"courier\"."),
  date: calendarDate.nullable().optional().describe("The day it should come, if Egor knows it. A new estimate from the courier replaces it."),
};
export const parcelInput = z.strictObject(parcelShape);
export type ParcelInput = z.input<typeof parcelInput>;
export const parcelPatch = parcelInput.partial();
export type ParcelPatch = z.input<typeof parcelPatch>;

const iso = (at: Date | null) => at?.toISOString() ?? null;

function toView(row: Parcel): ParcelView {
  const { number, courier, courierUrl, subStatus, tracking, issue, expectedFrom, expectedTo, ownDate, events, checkedAt, arrivedAt, statusAt } = row;
  const status = arrivedAt ? "delivered" : row.status;
  return {
    id: row.id,
    name: row.name,
    number,
    courier,
    courierName: courierName(courier, row.courierName),
    courierUrl,
    status,
    reason: arrivedAt ? null : problemReason(subStatus),
    tracking,
    issue,
    expectedFrom,
    expectedTo,
    ownDate,
    events,
    checkedAt: iso(checkedAt),
    deliveredAt: iso(arrivedAt) ?? (status === "delivered" ? (events[0]?.at ?? iso(statusAt)) : null),
    arrivedByHand: arrivedAt !== null,
  };
}

const rows = () => getDb().select().from(parcels).where(isNull(parcels.deletedAt)).all();

function requireRow(parcelId: number): Parcel {
  const row = getDb().select().from(parcels).where(and(eq(parcels.id, parcelId), isNull(parcels.deletedAt))).get();
  if (!row) throw notFound("Unknown parcel.");
  return row;
}

/** Those on their way with the most urgent first, then those that are here, the latest first. */
export function listParcels(): { coming: ParcelView[]; delivered: ParcelView[] } {
  const all = rows().map(toView);
  return {
    coming: all.filter((one) => one.status !== "delivered").sort((a, b) => byUrgency(a, b) || b.id - a.id),
    delivered: all.filter((one) => one.status === "delivered").sort((a, b) => Date.parse(b.deliveredAt!) - Date.parse(a.deliveredAt!)),
  };
}

export const getParcel = (parcelId: number): ParcelView => toView(requireRow(parcelId));

/** What Today shows: out for delivery, ready to collect, or expected today. */
export const cockpitParcels = (today = currentDay()): ParcelView[] => listParcels().coming.filter((one) => isDueToday(one, today));

/** For the notifications: what the courier says about each one that isn't here. */
export function newsParcels(): NewsParcel[] {
  return rows()
    .filter((row) => row.arrivedAt === null)
    .map(({ id: parcelId, name, courier, courierName: theirs, status, subStatus, statusAt, events }) => ({ id: parcelId, name, courier: courierName(courier, theirs), status, subStatus, statusAt, eventAt: events[0]?.at ?? null }));
}

/** One parcel per number: following it twice would use up two of 17TRACK's free ones. */
function requireNew(number: string, except = 0): void {
  const same = getDb().select({ name: parcels.name }).from(parcels).where(and(eq(parcels.number, number), isNull(parcels.deletedAt), ne(parcels.id, except))).get();
  if (same) throw conflict(`That number is here already: ${same.name}.`);
}

/** Nothing the last courier or number said holds for the next one. */
const fresh = (number: string | null, courier: number | null) => ({ number, courier, courierName: "", courierUrl: null, tracking: number ? ("queued" as const) : ("none" as const), issue: null, status: "waiting" as const, subStatus: null, expectedFrom: null, expectedTo: null, events: [], registeredAt: null, checkedAt: null });

export function createParcel(input: ParcelInput): ParcelView {
  const { name, number, courier, date } = parseInput(parcelInput, input);
  if (number) requireNew(number);
  const now = new Date();
  return toView(getDb().insert(parcels).values({ name, ...fresh(number || null, number ? (courier ?? null) : null), ownDate: date ?? null, statusAt: now, updatedAt: now }).returning().get());
}

/** Fields that are left out stay as they are. Another number or courier starts it over. */
export function updateParcel(parcelId: number, input: ParcelPatch): ParcelView {
  const before = requireRow(parcelId);
  const patch = parseInput(parcelPatch, input);
  const number = patch.number === undefined ? before.number : patch.number || null;
  const courier = patch.courier === undefined ? before.courier : patch.courier;
  if (number && number !== before.number) requireNew(number, parcelId);
  // Another number may well be another courier's.
  const next = number !== before.number ? fresh(number, number && patch.courier ? patch.courier : null) : number && courier !== null && courier !== before.courier ? fresh(number, courier) : {};
  const now = new Date();
  return save(parcelId, { ...next, ...("status" in next && { statusAt: now }), ...(patch.name !== undefined && { name: patch.name }), ...(patch.date !== undefined && { ownDate: patch.date }) });
}

function save(parcelId: number, values: Partial<Parcel>): ParcelView {
  return toView(getDb().update(parcels).set({ ...values, updatedAt: new Date() }).where(eq(parcels.id, parcelId)).returning().get());
}

/** "It's here". The courier's own news stays, so taking it back shows it again. */
export function markArrived(parcelId: number): ParcelView {
  const row = requireRow(parcelId);
  return row.arrivedAt || row.status === "delivered" ? toView(row) : save(parcelId, { arrivedAt: new Date() });
}

export function markNotArrived(parcelId: number): ParcelView {
  requireRow(parcelId);
  return save(parcelId, { arrivedAt: null });
}

/** Asks 17TRACK once more, e.g. when there are parcels left again. */
export function retryParcel(parcelId: number): ParcelView {
  const row = requireRow(parcelId);
  if (!row.number || !row.issue) throw invalid("There’s nothing to try again.");
  return save(parcelId, { tracking: "queued", issue: null });
}

export function deleteParcel(parcelId: number): void {
  requireRow(parcelId);
  save(parcelId, { deletedAt: new Date() });
}

export function restoreParcel(parcelId: number): void {
  const row = getDb().select().from(parcels).where(eq(parcels.id, parcelId)).get();
  if (!row) throw notFound("Unknown parcel.");
  if (row.number) requireNew(row.number, parcelId);
  save(parcelId, { deletedAt: null });
}
