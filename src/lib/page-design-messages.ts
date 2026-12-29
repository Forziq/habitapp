// Everything a designed page may say to the app. Nobody has read its code, so each message is checked here, and what it
// asks for is only done for what is on that page.
import { z } from "zod";
import { ROUTES } from "./collections";
import { MEDIA_STATUSES } from "./media";
import { NEEDS } from "./page-design";

const id = z.number().int().positive();
const words = z.string().max(300);
const px = z.number().min(-20_000).max(20_000);
const box = z.strictObject({ x: px, y: px, width: px, height: px });
/** How far down the page he was, to come back to. */
const scrolled = z.number().min(0).max(1_000_000);
const parts = [...new Set(Object.values(NEEDS).flat())];

export const pageMessage = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready") }),
  z.strictObject({ type: z.literal("error"), message: words }),
  /** An error of a browser extension's, or one the browser gives no details of. */
  z.strictObject({ type: z.literal("hidden") }),
  z.strictObject({ type: z.literal("check"), missing: z.array(z.enum(parts)).max(parts.length), faults: z.array(words).max(12) }),
  z.strictObject({ type: z.literal("move"), id, status: z.enum(MEDIA_STATUSES) }),
  z.strictObject({ type: z.literal("stars"), id, stars: z.number().min(0.5).max(5).multipleOf(0.5).nullable() }),
  z.strictObject({ type: z.literal("route"), route: z.enum(ROUTES) }),
  z.strictObject({ type: z.literal("open"), id, box: box.nullable(), scrolled }),
  z.strictObject({ type: z.literal("collection"), id, scrolled }),
  z.strictObject({ type: z.literal("write"), index: z.number().int().min(0).max(100) }),
  z.strictObject({ type: z.literal("pick") }),
  z.strictObject({ type: z.literal("links") }),
]);
export type PageMessage = z.output<typeof pageMessage>;
export type PageBox = z.output<typeof box>;
