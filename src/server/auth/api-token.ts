import type { ApiToken } from "@/db/schema";
import { verifyToken } from "@/server/services/tokens";

const WINDOW_MS = 60_000;
export const REQUESTS_PER_MINUTE = 120;

const globalForLimits = globalThis as unknown as { apiRequests?: Map<number, number[]> };
const requests = (globalForLimits.apiRequests ??= new Map<number, number[]>());

/** Seconds until this token may make another request, or 0 (and counts this one) if it may now. */
export function retryAfter(tokenId: number, now: number, limit = REQUESTS_PER_MINUTE): number {
  const recent = (requests.get(tokenId) ?? []).filter((t) => now - t < WINDOW_MS);
  requests.set(tokenId, recent);
  if (recent.length >= limit) return Math.ceil((recent[0] + WINDOW_MS - now) / 1000);
  recent.push(now);
  return 0;
}

export function errorResponse(status: number, code: string, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

type AuthenticateOptions = {
  verify?: (raw: string) => ApiToken | null;
  /** The WWW-Authenticate header of a 401. */
  challenge?: (wrongToken: boolean) => string;
};

/** The request's token, or the response to send when it is missing, wrong or used too often. */
export function authenticate(request: Request, { verify = verifyToken, challenge = () => "Bearer" }: AuthenticateOptions = {}): ApiToken | Response {
  const [, raw] = /^Bearer +(\S+)$/i.exec(request.headers.get("authorization") ?? "") ?? [];
  const token = raw ? verify(raw) : null;
  if (!token) {
    return errorResponse(401, "unauthorised", "Missing or invalid token.", { "WWW-Authenticate": challenge(raw !== undefined) });
  }
  const wait = retryAfter(token.id, Date.now());
  if (wait > 0) {
    return errorResponse(429, "rate_limited", `Too many requests. Try again in ${wait} s.`, { "Retry-After": String(wait) });
  }
  return token;
}
