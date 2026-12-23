// Daily exchange rates from Frankfurter (free, no key), for sizing a position in an account's own currency.
import { z } from "zod";
import { getDb } from "@/db/client";
import { fxRates } from "@/db/schema";
import type { DailyRates } from "@/lib/position-size";
import { env } from "@/server/env";
import { reportError } from "@/server/report-error";

/** They come out once a working day, in the afternoon. */
const REFRESH_MS = 6 * 3_600_000;
const RETRY_MS = 20 * 60_000;
const TIMEOUT_MS = 5_000;
const ROW = 1;

const answer = z.object({ base: z.literal("EUR"), date: z.iso.date(), rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive()) });

// On globalThis: the scheduler and the pages are separate bundles in one process.
const shared = globalThis as unknown as { fxTriedAt?: number; fxFetching?: Promise<void> };

/** null: none have come in yet. */
export function storedRates(): DailyRates | null {
  return getDb().select({ date: fxRates.date, rates: fxRates.rates }).from(fxRates).get() ?? null;
}

/** Fetches the rates when the stored ones are a few hours old. One that fails keeps the old ones and waits a while. */
export async function refreshDueRates(now = new Date()): Promise<void> {
  const last = getDb().select({ at: fxRates.fetchedAt }).from(fxRates).get()?.at.getTime();
  if (last !== undefined && now.getTime() - last < REFRESH_MS) return;
  if (shared.fxTriedAt && now.getTime() - shared.fxTriedAt < RETRY_MS) return;
  shared.fxTriedAt = now.getTime();
  shared.fxFetching = fetchRates(now);
  await shared.fxFetching;
}

/** For the calculator: waits for the first rates when there are none yet, as just after an install. */
export async function ratesNow(): Promise<DailyRates | null> {
  if (!storedRates()) {
    await refreshDueRates();
    await shared.fxFetching;
  }
  return storedRates();
}

async function fetchRates(now: Date): Promise<void> {
  try {
    const response = await fetch(env.fxRatesUrl, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" }, cache: "no-store" });
    if (!response.ok) throw new Error(`The exchange rates answered ${response.status}.`);
    const { date, rates } = answer.parse(await response.json());
    const values = { date, rates, fetchedAt: now };
    getDb().insert(fxRates).values({ id: ROW, ...values }).onConflictDoUpdate({ target: fxRates.id, set: values }).run();
  } catch (error) {
    reportError("[fx] fetching the exchange rates failed", error);
  }
}
