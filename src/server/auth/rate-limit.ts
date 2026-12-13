import { headers } from "next/headers";

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

const globalForLimits = globalThis as unknown as { loginFailures?: Map<string, number[]> };
const failures = (globalForLimits.loginFailures ??= new Map<string, number[]>());

/**
 * Client IP. Behind Caddy the last X-Forwarded-For entry is the one Caddy
 * added, so a client can't spoof it by sending its own header.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",").at(-1)!.trim();
  return h.get("x-real-ip") ?? "local";
}

function recent(ip: string, now: number): number[] {
  const list = (failures.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(ip, list);
  else failures.delete(ip);
  return list;
}

/** Minutes until another attempt is allowed, or 0 if allowed now. */
export function lockedForMinutes(ip: string, now = Date.now()): number {
  const list = recent(ip, now);
  if (list.length < MAX_FAILURES) return 0;
  return Math.ceil((list[0] + WINDOW_MS - now) / 60_000);
}

export function attemptsLeft(ip: string, now = Date.now()): number {
  return Math.max(0, MAX_FAILURES - recent(ip, now).length);
}

export function recordFailure(ip: string, now = Date.now()): void {
  failures.set(ip, [...recent(ip, now), now]);
}

export function clearFailures(ip: string): void {
  failures.delete(ip);
}
