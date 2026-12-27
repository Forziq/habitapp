// Short-lived links to images and money exports, signed by the app with HMAC. Kept apart from
// media.ts so services can make links without loading the image library.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { TradingSide } from "@/lib/trading";
import { env } from "./env";

export const LINK_SECONDS = 10 * 60;

export const VARIANTS = ["thumb", "full"] as const;
export type Variant = (typeof VARIANTS)[number];

const KEY_RE = /^(trade|capture|money|cover|task)\/[0-9a-f-]{36}$/;
export type MediaKind = "trade" | "capture" | "money" | "cover" | "task";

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

/** What a money export holds, as its address carries it. */
export type ExportParams = { listId: number; from: string; to: string; format: string };

const exportText = ({ listId, from, to, format }: ExportParams) => `export:${listId}:${from}:${to}:${format}`;

/** A link that downloads one money export without signing in, valid for about 10 minutes. */
export function exportUrl(params: ExportParams, now = new Date()): string {
  const exp = expiry(now);
  const { listId, from, to, format } = params;
  return `/api/money/export?list=${listId}&from=${from}&to=${to}&format=${format}&exp=${exp}&sig=${signature(`${exportText(params)}:${exp}`)}`;
}

export function verifyExportUrl(params: ExportParams, exp: string | null, sig: string | null, now = new Date()): boolean {
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now.getTime()) return false;
  return sameSignature(signature(`${exportText(params)}:${exp}`), sig);
}

/**
 * What one upload is for. A trade or plan takes the image as its screenshot (after: a plan's, taken later),
 * and so do a trading day's session and wrap-up.
 * "shot" is the Chrome extension's of a buy, "old" one of the old Solana journal's, by its row there.
 * "task" adds it to a task's notes, "setup" to a setup's examples. "money" keeps it as a screenshot to read. "journal" and "capture" only store it: the form that's being
 * filled in saves its key.
 */
export type UploadTarget = { kind: "trade"; tradeId: number } | { kind: "plan"; planId: number; after: boolean } | { kind: "session" | "wrap_up"; date: string; side: TradingSide } | { kind: "shot"; captureId: number } | { kind: "old"; shotId: string } | { kind: "task"; taskId: number } | { kind: "setup"; setupId: number } | { kind: "journal" } | { kind: "capture" } | { kind: "money" };

function targetText(target: UploadTarget): string {
  if (target.kind === "trade") return `trade:${target.tradeId}`;
  if (target.kind === "task") return `task:${target.taskId}`;
  if (target.kind === "setup") return `setup:${target.setupId}`;
  if (target.kind === "plan") return `${target.after ? "plan-after" : "plan"}:${target.planId}`;
  if (target.kind === "shot") return `shot:${target.captureId}`;
  if (target.kind === "old") return `old:${target.shotId}`;
  if (target.kind === "session" || target.kind === "wrap_up") return `${target.kind}:${target.date}${target.side === "solana" ? ":solana" : ""}`;
  return target.kind;
}

/** Where to upload one image, valid for about 10 minutes. */
export function uploadUrl(target: UploadTarget, now = new Date()): string {
  const exp = expiry(now);
  const to = targetText(target);
  return `/api/media/upload?to=${to}&exp=${exp}&sig=${signature(`upload:${to}:${exp}`)}`;
}

export function verifyUploadUrl(to: string | null, exp: string | null, sig: string | null, now = new Date()): UploadTarget | null {
  if (!to || !exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now.getTime()) return null;
  if (!sameSignature(signature(`upload:${to}:${exp}`), sig)) return null;
  if (to === "capture" || to === "journal" || to === "money") return { kind: to };
  const day = to.match(/^(session|wrap_up):(\d{4}-\d{2}-\d{2})(:solana)?$/);
  if (day) return { kind: day[1] as "session" | "wrap_up", date: day[2], side: day[3] ? "solana" : "futures_forex" };
  const old = to.match(/^old:([0-9a-f-]{36})$/);
  if (old) return { kind: "old", shotId: old[1] };
  const match = to.match(/^(trade|plan|plan-after|shot|task|setup):(\d+)$/);
  if (!match) return null;
  const owner = Number(match[2]);
  if (match[1] === "task") return { kind: "task", taskId: owner };
  if (match[1] === "setup") return { kind: "setup", setupId: owner };
  if (match[1] === "shot") return { kind: "shot", captureId: owner };
  return match[1] === "trade" ? { kind: "trade", tradeId: owner } : { kind: "plan", planId: owner, after: match[1] === "plan-after" };
}

export type ImageLinks = { thumb: string; full: string };

export function imageLinks(key: string): ImageLinks {
  return { thumb: imageUrl(key, "thumb"), full: imageUrl(key, "full") };
}
