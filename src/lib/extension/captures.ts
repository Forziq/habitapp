// What the Chrome extension sends: a capture at every buy, with a recap once the trade is over, and the
// tokens Egor looked at and left alone. The shapes are the old journal's, which the extension was built for.
import { z } from "zod";
import { RULE_IDS } from "./schema";

const MAX_PER_BATCH = 50;
const MAX_PATH_POINTS = 600;

const clientId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const mint = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Not a Solana address");
const strategy = z.string().trim().min(1).max(40).nullable();
const finite = z.number();
const ms = z.number().int().min(0).nullish();
const pct = finite.nullish();
const price = finite.min(0).nullish();
const time = z.iso.datetime().nullish();

/** Every field is optional: a recap can come before the trade is over, or without prices. */
const recapSchema = z.object({
  pageOpenedAt: time,
  pageToBuyMs: ms,
  openPrice: price,
  buyPrice: price,
  belowHighAtBuyPct: pct,
  sinceOpenAtBuyPct: pct,
  stability: z.object({ biggestDropPct: pct, windowMinutes: finite.min(0).nullish(), belowHighPct: pct }).nullish(),
  sizeSol: finite.min(0).max(1_000_000).nullish(),
  warningsAtBuy: z.array(z.enum(RULE_IDS)).max(20).optional(),
  addCount: z.number().int().min(0).optional(),
  heldMs: ms,
  peakPct: pct,
  lowPct: pct,
  resultPct: pct,
  resultSol: finite.nullish(),
  closedAt: time,
  /** Why there are no prices. */
  reason: z.string().max(200).nullish(),
});
export type Recap = z.infer<typeof recapSchema>;

const pathSchema = z
  .array(z.tuple([finite.min(0), finite.min(0)]))
  .max(MAX_PATH_POINTS)
  .refine((path) => path.every(([seconds], i) => i === 0 || seconds > path[i - 1][0]), "Seconds must be ascending");

/** Numbers under any name, because the extension adds some over time. */
const statsSchema = z.object({ badge: z.enum(["pass", "fail", "incomplete"]) }).catchall(finite);

const captureSchema = z.object({
  clientCaptureId: clientId,
  mint,
  capturedAt: z.iso.datetime(),
  source: z.enum(["padre"]),
  strategy,
  decisionMs: z.number().int().min(0).max(86_400_000).nullable(),
  typedAmountSol: z.number().min(0).max(1_000_000).nullable(),
  stats: statsSchema,
  ignoredWarnings: z
    .array(
      z.object({
        ruleId: z.enum(RULE_IDS),
        message: z.string().max(300),
        values: z.record(z.string().max(40), z.union([finite, z.string().max(100), z.boolean(), z.null()])),
      }),
    )
    .max(20),
  matchedPost: z.object({ id: z.string().min(1).max(100), account: z.string().max(100), text: z.string().max(2000) }).nullable(),
  recap: recapSchema.optional(),
  path: pathSchema.optional(),
});
export type Capture = z.infer<typeof captureSchema>;

const passSchema = z.object({ clientPassId: clientId, mint, passedAt: z.iso.datetime(), strategy, stats: statsSchema });
export type Pass = z.infer<typeof passSchema>;

export const captureBatch = z.object({ captures: z.array(captureSchema).min(1).max(MAX_PER_BATCH) });
export const passBatch = z.object({ passes: z.array(passSchema).min(1).max(MAX_PER_BATCH) });
export const shotRequest = z.object({ clientCaptureId: clientId });

/** How many fields say something: null, an empty list and an empty block don't. */
function filledFields(recap: Recap): number {
  return Object.values(recap).filter((value) => {
    if (value === null || value === undefined) return false;
    if (Array.isArray(value)) return value.length > 0;
    return typeof value !== "object" || Object.values(value).some((part) => part !== null && part !== undefined);
  }).length;
}

/** A recap sent again replaces the stored one when it's the first of a finished trade, or says more. */
export function recapIsNewer(stored: Recap | null | undefined, next: Recap): boolean {
  if (!stored) return filledFields(next) > 0;
  if (!!next.closedAt !== !!stored.closedAt) return !!next.closedAt;
  return filledFields(next) > filledFields(stored);
}

/** The buy lands between 30 seconds before and 5 minutes after the click. */
const BEFORE_MS = 30_000;
const AFTER_MS = 5 * 60_000;

export type LinkCandidate = { positionKey: string; /** When it bought. */ buys: Date[] };

/** The position a capture belongs to: the one with a buy nearest to the click. The earlier buy wins a tie, then the smaller key. */
export function positionOfCapture(capturedAt: Date, candidates: LinkCandidate[]): string | null {
  const click = capturedAt.getTime();
  const near = candidates
    .flatMap(({ positionKey, buys }) => buys.map((buy) => ({ positionKey, at: buy.getTime() })))
    .filter(({ at }) => at >= click - BEFORE_MS && at <= click + AFTER_MS)
    .sort((a, b) => Math.abs(a.at - click) - Math.abs(b.at - click) || a.at - b.at || (a.positionKey < b.positionKey ? -1 : 1));
  return near[0]?.positionKey ?? null;
}
