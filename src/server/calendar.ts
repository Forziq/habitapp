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

/** Where a task opens in the app, for the calendar feed and Reminders. */
export function taskUrl({ id, listId }: { id: number; listId: number }): string {
  return new URL(`/tasks/${listId}?task=${id}`, env.appUrl).href;
}

/** A page of the app as a whole address. */
export const appLink = (href: string): string => new URL(href, env.appUrl).href;

/** The week of a class in the app, for the calendar feed. */
export function classUrl(date: string): string {
  return new URL(`/classes?week=${date}`, env.appUrl).href;
}

export function calendarHost(): string {
  return new URL(env.appUrl).hostname;
}
