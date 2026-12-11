import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";

export function newCalendarToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Constant-time comparison (hashing first makes the lengths equal). */
export function tokensMatch(given: string, stored: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(stored).digest();
  return timingSafeEqual(a, b);
}

export function calendarFeedUrl(token: string): string {
  const url = new URL(`/cal/${token}.ics`, env.appUrl);
  return url.href.replace(/^https?:/, "webcal:");
}

export function calendarHost(): string {
  return new URL(env.appUrl).hostname;
}
