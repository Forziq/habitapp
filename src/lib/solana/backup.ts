// The old Solana journal's backup file (Settings → Backup there): Egor's own rows, without the images and
// without anything that can be read from the chain again. Amounts, prices and times are text in it.
import { z } from "zod";
import { CORRECTION_TYPES } from "@/lib/positions/types";
import type { CoachReview } from "@/lib/trading";

const VERSION = 1;

const text = z.string().nullable();
const time = z.iso.datetime({ offset: true });
const day = z.iso.date();
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const lamports = z.string().regex(/^-?\d+$/);
const rating = z.number().int().nullable();
const grade = z.enum(["A", "B", "C", "D", "F"]).nullable();
const key = z.string().min(1);
const uuid = z.guid();
/** An event by what names it on the chain: its number changes when the history is read again. */
const eventRef = z.object({ signature: z.string().min(1), eventIndex: z.number().int() });
export type EventRef = z.infer<typeof eventRef>;

const periodReview = { stats: z.record(z.string(), z.unknown()), statsAt: time, lessons: text, patterns: text, notes: text, updatedAt: time };
const aiReview = { status: z.string(), finishedAt: time.nullable(), model: z.string(), output: z.unknown() };

const backupSchema = z.object({
  version: z.literal(VERSION),
  createdAt: time,
  tables: z.object({
    settings: z.array(z.object({ sessionGapMinutes: z.number().int().min(1), breakevenPct: decimal, dustPct: decimal, dustSolLamports: lamports })),
    wallets: z.array(z.object({ id: uuid, address: z.string().min(1), createdAt: time, activatedAt: time, historyStart: time.nullable() })),
    strategies: z.array(z.object({ id: uuid, name: z.string(), archived: z.boolean() })),
    tags: z.array(z.object({ id: uuid, name: z.string(), polarity: z.enum(["mistake", "positive"]), archived: z.boolean() })),
    emotions: z.array(z.object({ id: uuid, name: z.string(), archived: z.boolean() })),
    rules: z.array(
      z.object({ id: uuid, name: z.string(), description: text, autoType: text, threshold: decimal.nullable(), thresholdUnit: z.enum(["sol", "pct"]).nullable(), active: z.boolean(), archived: z.boolean() }),
    ),
    reflections: z.array(
      z.object({
        positionKey: key,
        reviewedAt: time.nullable(),
        updatedAt: time,
        grade,
        strategyId: uuid.nullable(),
        emotionId: uuid.nullable(),
        confidence: rating,
        terminal: z.enum(["axiom", "padre", "other"]).nullable(),
        lesson: text,
        notes: text,
        planned: z.boolean().nullable(),
        entryReason: text,
        confirmation: text,
        invalidation: text,
        plannedTargetMc: decimal.nullable(),
        plannedTargetPct: decimal.nullable(),
        plannedStopMc: decimal.nullable(),
        plannedStopPct: decimal.nullable(),
        preNotes: text,
        wentWell: text,
        wentBadly: text,
        entryQuality: rating,
        exitQuality: rating,
        wouldChange: text,
        takeAgain: z.boolean().nullable(),
        outcomeDriver: z.enum(["good_execution", "luck", "poor_execution", "mixed"]).nullable(),
      }),
    ),
    reflection_tags: z.array(z.object({ positionKey: key, tagId: uuid })),
    rule_results: z.array(z.object({ positionKey: key, ruleId: uuid, result: z.enum(["followed", "broken"]) })),
    screenshots: z.array(z.object({ id: uuid, positionKey: key, kind: z.enum(["pre_entry", "exit", "other"]), storagePath: z.string().min(1), bytes: z.number().int(), createdAt: time })),
    corrections: z.array(
      z.object({ id: uuid, walletId: uuid, type: z.enum(CORRECTION_TYPES), payload: z.record(z.string(), z.unknown()), note: text, createdAt: time, event: eventRef.nullable() }),
    ),
    daily_reviews: z.array(
      z.object({ day, wentWell: text, biggestMistake: text, followedPlan: z.enum(["yes", "partly", "no"]).nullable(), repeat: text, avoid: text, executionGrade: grade, discipline: rating, journal: text, updatedAt: time }),
    ),
    weekly_reviews: z.array(z.object({ weekStart: day, ...periodReview })),
    monthly_reviews: z.array(z.object({ monthStart: day, ...periodReview })).default([]),
    counterparties: z.array(z.object({ walletId: uuid, address: z.string().min(1), label: text, kind: z.enum(["cashback", "deposit", "withdrawal", "ignore"]) })),
    sol_allocations: z.array(z.object({ event: eventRef, positionKey: key, amount: lamports, method: z.enum(["fee_prorata", "even", "manual"]), createdAt: time })),
    ai_reviews: z.array(z.object({ positionKey: key, ...aiReview })),
    ai_daily_reviews: z.array(z.object({ day, ...aiReview })),
    ai_period_reviews: z.array(z.object({ kind: z.enum(["week", "month"]), periodStart: day, ...aiReview })).default([]),
  }),
});
export type Backup = z.output<typeof backupSchema>;
export type BackupTables = Backup["tables"];

export class BackupError extends Error {}

export function readBackup(file: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(file);
  } catch {
    throw new BackupError("That isn't a backup of the old journal. Choose the .json file from its Settings → Backup.");
  }
  const { version } = z.object({ version: z.unknown() }).catch({ version: undefined }).parse(raw);
  if (version === undefined) throw new BackupError("That isn't a backup of the old journal. Choose the .json file from its Settings → Backup.");
  if (version !== VERSION) throw new BackupError(`This backup is version ${JSON.stringify(version)}. Only version ${VERSION} can be read.`);
  const parsed = backupSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  throw new BackupError(`The backup doesn't fit at ${issue.path.join(".")}: ${issue.message}`);
}

/** The same rows for wallets known here under other ids: every position key starts with its wallet's. */
export function withWalletIds(backup: Backup, ids: ReadonlyMap<string, string>): Backup {
  if ([...ids].every(([old, now]) => old === now)) return backup;
  const swap = (value: unknown): unknown => {
    if (typeof value === "string") {
      const id = value.slice(0, 36);
      const now = ids.get(id);
      return now !== undefined && (value.length === 36 || value[36] === ":") ? now + value.slice(36) : value;
    }
    if (Array.isArray(value)) return value.map(swap);
    if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([name, one]) => [swap(name), swap(one)]));
    return value;
  };
  return swap(backup) as Backup;
}

// In words ------------------------------------------------------------------------------------------

const lines = (parts: (string | null | false | undefined)[]): string => parts.filter(Boolean).join("\n");
const titled = (title: string, value: string | null) => value?.trim() && `${title}: ${value.trim()}`;

const FOLLOWED = { yes: "yes", partly: "partly", no: "no" };

/** A day's review as one comment, each answer under its question. Empty when nothing was answered. */
export function dailyComment(review: BackupTables["daily_reviews"][number]): string {
  return lines([
    review.journal?.trim(),
    titled("Went well", review.wentWell),
    titled("Biggest mistake", review.biggestMistake),
    titled("Repeat", review.repeat),
    titled("Avoid", review.avoid),
    lines([
      [review.executionGrade && `Execution ${review.executionGrade}`, review.discipline !== null && `discipline ${review.discipline} of 5`, review.followedPlan && `followed the plan: ${FOLLOWED[review.followedPlan]}`].filter(Boolean).join(", "),
    ]),
  ]);
}

const RULE_CHECKS: Record<string, (threshold: string, unit: string) => string> = {
  MAX_TRADES_PER_SESSION: (n) => `At most ${n} trades in a session.`,
  MAX_LOSS_PER_TRADE: (n, unit) => `Lose at most ${n}${unit} on a trade.`,
  NO_ENTRY_AFTER_N_LOSSES: (n) => `No new trade after ${n} losses in a row.`,
};

/** A rule's description with the limit the old journal checked by itself. */
export function ruleDescription({ description, autoType, threshold, thresholdUnit }: BackupTables["rules"][number]): string | null {
  const limit = autoType && threshold && RULE_CHECKS[autoType]?.(threshold, thresholdUnit === "pct" ? "%" : " SOL");
  return lines([description?.trim(), limit]) || null;
}

const cited = z.array(z.object({ evidence: z.string(), claim: z.string().optional(), tag: z.string().optional(), rule: z.string().optional(), pattern: z.string().optional() })).default([]);
const coachOutput = z.object({
  summary: z.string(),
  contradictions: cited,
  patterns: cited,
  suggested_mistake_tags: cited,
  suggested_positive_tags: cited,
  rule_flags: cited,
  questions_for_you: z.array(z.string()).default([]),
  data_gaps: z.array(z.string()).default([]),
});

/** The old AI coach's findings in the three parts reviews have here. Null when it never finished one. */
export function oldCoachReview({ status, finishedAt, model, output }: Pick<BackupTables["ai_reviews"][number], "status" | "finishedAt" | "model" | "output">): CoachReview | null {
  const parsed = coachOutput.safeParse(output);
  if (status !== "done" || !finishedAt || !parsed.success) return null;
  const { summary, contradictions, patterns, suggested_mistake_tags, suggested_positive_tags, rule_flags, questions_for_you, data_gaps } = parsed.data;
  const found = (items: z.output<typeof cited>) => items.map(({ claim, tag, rule, pattern, evidence }) => `${claim ?? tag ?? rule ?? pattern}: ${evidence}`);
  const NOTHING = "Nothing named.";
  return {
    wentWrong: lines([summary, ...found(contradictions), ...found(patterns), ...found(suggested_mistake_tags), ...found(rule_flags)]) || NOTHING,
    didWell: lines(found(suggested_positive_tags)) || NOTHING,
    nextTime: lines([...questions_for_you, ...data_gaps]) || NOTHING,
    couldntRead: null,
    reviewedAt: new Date(finishedAt).toISOString(),
    model,
  };
}
