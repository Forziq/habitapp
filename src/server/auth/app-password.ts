import { createHash } from "node:crypto";
import type { ApiToken } from "@/db/schema";
import { verifyAppPassword } from "@/server/services/tokens";
import { retryAfter } from "./api-token";

const WINDOW_MS = 15 * 60_000;
const MAX_WRONG_PASSWORDS = 10;
/** Setting up an account asks several things about every list, so this is higher than for the API. */
const REQUESTS_PER_MINUTE = 300;

const globalForLimits = globalThis as unknown as { wrongAppPasswords?: Map<string, Map<string, number>> };
/** Per address, the wrong passwords tried and when. */
const wrong = (globalForLimits.wrongAppPasswords ??= new Map<string, Map<string, number>>());

/** Behind Caddy the last entry is the one Caddy added, so it can't be made up. */
function address(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}

function recentlyWrong(ip: string, now: number): Map<string, number> {
  const recent = new Map([...(wrong.get(ip) ?? [])].filter(([, at]) => now - at < WINDOW_MS));
  if (recent.size > 0) wrong.set(ip, recent);
  else wrong.delete(ip);
  return recent;
}

export type AppPasswordResult = { token: ApiToken } | { status: 401 } | { status: 429; retryAfter: number };

/**
 * Checks the app password sent with HTTP Basic. Any user name will do. What counts towards the
 * limit is how many different wrong passwords an address tries: a device whose password was
 * revoked keeps sending the same one, and mustn't lock out the others at home.
 */
export function checkAppPassword(request: Request, now = Date.now()): AppPasswordResult {
  const [, encoded] = /^Basic +(\S+)$/i.exec(request.headers.get("authorization") ?? "") ?? [];
  if (!encoded) return { status: 401 };
  const ip = address(request);
  const failures = recentlyWrong(ip, now);
  if (failures.size >= MAX_WRONG_PASSWORDS) {
    return { status: 429, retryAfter: Math.ceil((Math.min(...failures.values()) + WINDOW_MS - now) / 1000) };
  }

  const credentials = Buffer.from(encoded, "base64").toString("utf8");
  const password = credentials.slice(credentials.indexOf(":") + 1).trim();
  const token = verifyAppPassword(password, new Date(now));
  if (!token) {
    const key = createHash("sha256").update(password).digest("hex");
    wrong.set(ip, new Map([...failures, [key, failures.get(key) ?? now]]));
    return { status: 401 };
  }
  const wait = retryAfter(token.id, now, REQUESTS_PER_MINUTE);
  return wait > 0 ? { status: 429, retryAfter: wait } : { token };
}
