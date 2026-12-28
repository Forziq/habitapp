// Follows parcels through 17TRACK. A new account has 200 for free, once: each number is registered a single time, and
// asking about it again costs nothing. It asks the couriers itself, every 6 to 12 hours, so once an hour is plenty here.
// A tracking number is as good as a key to the parcel: none ever goes in a log or an error report.
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { parcels, settings, type Parcel } from "@/db/schema";
import { isValidDate } from "@/lib/day";
import { statusFrom, type ParcelEvent } from "@/lib/parcels";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";

const TIMEOUT_MS = 8_000;
/** The most numbers it takes at once. */
const BATCH = 40;
const HOUR_MS = 3_600_000;
/** The first news comes within seconds, or a few minutes at times. */
export const FIRST_LOOK_MS = 15_000;
const EARLY_LOOK_MS = 5 * 60_000;
/** "It's here" and removing can be undone. Only then is it told to stop, because it starts again only once. */
const UNDO_MS = 10 * 60_000;
const PAUSE_MS = 10 * 60_000;
const MOST_EVENTS = 60;

const REGISTERED_ALREADY = -18019901;
const NOT_REGISTERED = -18019902;
const NO_COURIER = -18019903;
const DAILY_LIMIT = -18019907;
const USED_UP = -18019908;
const BAD_NUMBER = [-18010011, -18010012, -18010013];
const BAD_KEY = [-18010001, -18010002, -18010004];

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { parcelsFetching?: Promise<void>; parcelsPausedUntil?: number; parcelsRefused?: boolean };

class Track17Error extends Error {
  constructor(
    message: string,
    readonly pauseMs: number,
    readonly refused = false,
  ) {
    super(message);
  }
}

export type TrackingState = { /** There's a key. */ on: boolean; /** 17TRACK didn't take it. */ refused: boolean; /** How many more it will follow. null: not known yet. */ left: number | null };

export function trackingState(): TrackingState {
  const left = getDb().select({ left: settings.parcelsLeft }).from(settings).get()?.left ?? null;
  return { on: env.track17Key !== null, refused: shared.parcelsRefused === true, left };
}

const envelope = z.object({ code: z.number(), data: z.unknown() });
const rejected = z.array(z.object({ number: z.string(), error: z.object({ code: z.number() }) })).default([]);
const registered = z.object({ accepted: z.array(z.object({ number: z.string(), carrier: z.number().int().nullish() })).default([]), rejected });
const text = z.string().transform((value) => value.trim().slice(0, 300));
const eventShape = z.object({
  time_utc: z.string().nullish(),
  time_iso: z.string().nullish(),
  description: text.nullish(),
  description_translation: z.object({ description: text.nullish() }).nullish(),
  location: text.nullish(),
});
const trackInfo = z.object({
  latest_status: z.object({ status: z.string(), sub_status: z.string().nullish() }),
  time_metrics: z.object({ estimated_delivery_date: z.object({ from: z.string().nullish(), to: z.string().nullish() }).nullish() }).nullish(),
  tracking: z.object({ providers: z.array(z.object({ provider: z.object({ key: z.number().int().nullish(), name: text.nullish(), homepage: z.string().nullish() }).nullish(), events: z.array(eventShape).nullish() })).nullish() }).nullish(),
});
const informed = z.object({ accepted: z.array(z.object({ number: z.string(), track_info: z.unknown() })).default([]), rejected });

/** Throws a Track17Error with only a code in it, never what was sent or answered. */
async function ask<S extends z.ZodType>(method: string, body: object[], shape: S): Promise<z.output<S>> {
  const response = await fetch(`${env.track17Url}/track/v2.4/${method}`, {
    method: "POST",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "content-type": "application/json", accept: "application/json", "17token": env.track17Key! },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (response.status === 401) throw new Track17Error("17TRACK refused the key.", HOUR_MS, true);
  if (!response.ok) throw new Track17Error(`17TRACK answered ${response.status} to ${method}.`, PAUSE_MS);
  const answer = envelope.safeParse(await response.json().catch(() => null));
  if (!answer.success) throw new Track17Error(`17TRACK's answer to ${method} can't be read.`, PAUSE_MS);
  const { code, data } = answer.data;
  if (code !== 0) throw new Track17Error(`17TRACK answered code ${code} to ${method}.`, HOUR_MS, BAD_KEY.includes(code));
  const parsed = shape.safeParse(data);
  if (!parsed.success) throw new Track17Error(`17TRACK's answer to ${method} isn't as expected.`, HOUR_MS);
  return parsed.data;
}

/** Changes a parcel, unless it got another number while 17TRACK was being asked. */
function set(row: Parcel, values: Partial<Parcel>): void {
  getDb().update(parcels).set(values).where(and(eq(parcels.id, row.id), eq(parcels.number, row.number!), eq(parcels.tracking, row.tracking))).run();
}

async function registerNew(rows: Parcel[], now: Date): Promise<void> {
  const answer = await ask("register", rows.map(({ number, courier }) => ({ number, ...(courier === null ? { auto_detection: true } : { carrier: courier }) })), registered);
  const accepted = new Map(answer.accepted.map((one) => [one.number, one]));
  const refused = new Map(answer.rejected.map((one) => [one.number, one.error.code]));
  let unknown: number | null = null;
  for (const row of rows) {
    const code = refused.get(row.number!);
    if (accepted.has(row.number!) || code === REGISTERED_ALREADY) set(row, { tracking: "on", issue: null, registeredAt: now, checkedAt: null, courier: accepted.get(row.number!)?.carrier || row.courier });
    else if (code === NO_COURIER) set(row, { tracking: "stopped", issue: "courier" });
    else if (code === USED_UP) set(row, { tracking: "stopped", issue: "quota" });
    else if (code !== undefined && BAD_NUMBER.includes(code)) set(row, { tracking: "stopped", issue: "number" });
    else unknown = code ?? 0;
  }
  const { quota_remain: left } = await ask("getquota", [], z.object({ quota_remain: z.number().int() }));
  getDb().update(settings).set({ parcelsLeft: left }).run();
  // Those stay queued. Asked every minute they'd be a nuisance.
  if (unknown !== null) throw new Track17Error(unknown === DAILY_LIMIT ? "17TRACK's daily limit is reached." : `17TRACK answered code ${unknown} for a parcel.`, HOUR_MS);
}

const day = (value: string | null | undefined): string | null => {
  const date = value?.slice(0, 10) ?? "";
  return isValidDate(date) ? date : null;
};
const moment = (value: string | null | undefined): string | null => (value && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
const website = (value: string | null | undefined): string | null => (value && /^https?:\/\//.test(value) ? value : null);

/** What 17TRACK knows about a parcel, as its row has it. */
function newsFor(row: Parcel, { latest_status: latest, time_metrics: times, tracking }: z.output<typeof trackInfo>, now: Date): Partial<Parcel> {
  const providers = tracking?.providers ?? [];
  const events: ParcelEvent[] = providers
    .flatMap((one) => one.events ?? [])
    .map((event) => ({ at: moment(event.time_utc) ?? moment(event.time_iso), text: event.description_translation?.description || event.description || "", place: event.location || null }))
    .filter((event) => event.text !== "")
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
    .slice(0, MOST_EVENTS);
  const courier = providers.find(({ provider }) => provider?.key === row.courier)?.provider ?? providers[0]?.provider;
  const heard = statusFrom(latest.status, latest.sub_status ?? null);
  // A courier's site that's down for a while doesn't undo what it said before.
  const lost = heard === "waiting" && row.status !== "waiting";
  const status = lost ? row.status : heard;
  const estimate = times?.estimated_delivery_date;
  const [expectedFrom, expectedTo] = [day(estimate?.from), day(estimate?.to)];
  const moved = (expectedFrom ?? expectedTo) !== null && (expectedFrom !== row.expectedFrom || expectedTo !== row.expectedTo);
  return {
    checkedAt: now,
    status,
    subStatus: lost ? row.subStatus : (latest.sub_status ?? null),
    ...(status !== row.status && { statusAt: now }),
    events: events.length > 0 ? events : row.events,
    ...(courier && { courier: row.courier ?? courier.key ?? null, courierName: courier.name ?? row.courierName, courierUrl: website(courier.homepage) ?? row.courierUrl }),
    ...(moved && { expectedFrom, expectedTo, ownDate: null }),
  };
}

async function lookUp(rows: Parcel[], now: Date): Promise<void> {
  const answer = await ask("gettrackinfo", rows.map(({ number, courier }) => ({ number, ...(courier !== null && { carrier: courier }) })), informed);
  const known = new Map(answer.accepted.map((one) => [one.number, trackInfo.safeParse(one.track_info)]));
  const gone = new Set(answer.rejected.filter(({ error }) => error.code === NOT_REGISTERED).map(({ number }) => number));
  for (const row of rows) {
    const info = known.get(row.number!);
    // It forgets one 90 days after it stopped. Just after registering it may not know it yet.
    const forgotten = gone.has(row.number!) && now.getTime() - row.registeredAt!.getTime() > HOUR_MS;
    set(row, info?.success ? newsFor(row, info.data, now) : { checkedAt: now, ...(forgotten && { tracking: "stopped" }) });
  }
}

async function stopFollowing(rows: Parcel[]): Promise<void> {
  // Whatever it says to each: one it doesn't follow is stopped too.
  await ask("stoptrack", rows.map(({ number, courier }) => ({ number, ...(courier !== null && { carrier: courier }) })), z.unknown());
  getDb().update(parcels).set({ tracking: "stopped" }).where(inArray(parcels.id, rows.map(({ id }) => id))).run();
}

const isOver = (row: Parcel) => row.deletedAt !== null || row.arrivedAt !== null || row.status === "delivered";
const overSince = (row: Parcel) => (row.deletedAt ?? row.arrivedAt ?? row.statusAt).getTime();

function isDue({ checkedAt, registeredAt, status }: Parcel, now: number): boolean {
  const since = registeredAt?.getTime() ?? 0;
  if (!checkedAt) return now - since >= FIRST_LOOK_MS;
  return now - checkedAt.getTime() >= (status === "waiting" && now - since < HOUR_MS ? EARLY_LOOK_MS : HOUR_MS);
}

async function work(at: Date): Promise<void> {
  const now = at.getTime();
  const rows = getDb().select().from(parcels).where(and(inArray(parcels.tracking, ["queued", "on"]), isNotNull(parcels.number))).orderBy(asc(parcels.checkedAt), asc(parcels.id)).all();
  const queued = rows.filter((row) => row.tracking === "queued" && !isOver(row)).slice(0, BATCH);
  if (queued.length > 0) await registerNew(queued, at);
  const followed = rows.filter((row) => row.tracking === "on");
  const due = followed.filter((row) => !isOver(row) && isDue(row, now)).slice(0, BATCH);
  if (due.length > 0) await lookUp(due, at);
  const done = followed.filter((row) => isOver(row) && now - overSince(row) >= UNDO_MS).slice(0, BATCH);
  if (done.length > 0) await stopFollowing(done);
}

/** Registers new parcels, asks about those that are due and lets go of those that are here. Never throws. */
export async function refreshDueParcels(now = new Date()): Promise<void> {
  if (!env.track17Key || (shared.parcelsPausedUntil ?? 0) > now.getTime()) return;
  if (shared.parcelsFetching) return shared.parcelsFetching;
  const running = work(now)
    .then(() => {
      shared.parcelsRefused = false;
    })
    .catch((error: unknown) => {
      const known = error instanceof Track17Error ? error : null;
      shared.parcelsRefused = known?.refused ?? shared.parcelsRefused;
      shared.parcelsPausedUntil = now.getTime() + (known?.pauseMs ?? PAUSE_MS);
      reportError("[parcels] asking 17TRACK failed", error);
    })
    .finally(() => {
      shared.parcelsFetching = undefined;
    });
  shared.parcelsFetching = running;
  return running;
}

/** After he pressed Try again, or added one: a pause that's still on is over. */
export function resumeParcels(): void {
  shared.parcelsPausedUntil = undefined;
}
