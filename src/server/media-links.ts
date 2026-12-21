// Short-lived links to images, signed by the app with HMAC. Kept apart from media.ts so
// services can make links without loading the image library.
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env";

export const LINK_SECONDS = 10 * 60;

export const VARIANTS = ["thumb", "full"] as const;
export type Variant = (typeof VARIANTS)[number];

const KEY_RE = /^(trade|capture)\/[0-9a-f-]{36}$/;
export type MediaKind = "trade" | "capture";

export function isMediaKey(key: string): boolean {
  return KEY_RE.test(key);
}

// The signature covers the whole request, so a link can't be pointed elsewhere.
function signature(payload: string): string {
  return createHmac("sha256", env.sessionSecret).update(`media:${payload}`).digest("base64url");
}

function sameSignature(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

function expiry(now: Date): number {
  // Rounded up to the minute, so a page shows the same links for a while and the browser can cache them.
  return Math.ceil((now.getTime() / 1000 + LINK_SECONDS) / 60) * 60;
}

/** A link to an image, valid for about 10 minutes. */
export function imageUrl(key: string, variant: Variant, now = new Date()): string {
  const exp = expiry(now);
  return `/api/media/${key}/${variant}?exp=${exp}&sig=${signature(`read:${key}:${variant}:${exp}`)}`;
}

export function verifyImageUrl(key: string, variant: Variant, exp: string | null, sig: string | null, now = new Date()): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now.getTime()) return false;
  return sameSignature(signature(`read:${key}:${variant}:${exp}`), sig);
}

/** Where to upload one image for a trade (by id) or for a capture, valid for about 10 minutes. */
export function uploadUrl(target: { kind: "trade"; tradeId: number } | { kind: "capture" }, now = new Date()): string {
  const exp = expiry(now);
  const to = target.kind === "trade" ? `trade:${target.tradeId}` : "capture";
  return `/api/media/upload?to=${to}&exp=${exp}&sig=${signature(`upload:${to}:${exp}`)}`;
}

export type UploadTarget = { kind: "trade"; tradeId: number } | { kind: "capture" };

export function verifyUploadUrl(to: string | null, exp: string | null, sig: string | null, now = new Date()): UploadTarget | null {
  if (!to || !exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now.getTime()) return null;
  if (!sameSignature(signature(`upload:${to}:${exp}`), sig)) return null;
  if (to === "capture") return { kind: "capture" };
  const match = to.match(/^trade:(\d+)$/);
  return match ? { kind: "trade", tradeId: Number(match[1]) } : null;
}

export type ImageLinks = { thumb: string; full: string };

export function imageLinks(key: string): ImageLinks {
  return { thumb: imageUrl(key, "thumb"), full: imageUrl(key, "full") };
}
