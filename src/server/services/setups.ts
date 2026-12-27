// The playbook: what each setup is, what has to be there before it's taken, how it should look, and what it came to.
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { setupConditions, setups, tradeConditions, trades } from "@/db/schema";
import type { TradingSide } from "@/lib/trading";
import { invalid, notFound, parseInput, ServiceError } from "./errors";
import { currentTradingMode } from "./settings";
import { CONDITION_MAX, CONDITIONS_MAX, getTradingStats, listTrades, type StatsResult, type TradeRow } from "./trading";
import { attachImages, conditionsOf, name, screenshotsOf, TEXT_MAX, type Condition, type NewImage, type Screenshot } from "./trading-shared";
import { defined, id } from "./validation";

export type SetupView = {
  id: number;
  name: string;
  /** The half of the journal it's for. null: both. */
  side: TradingSide | null;
  idea: string | null;
  archived: boolean;
  /** there: trades it was marked on as met, of those checked. */
  conditions: (Condition & { there: number; checked: number })[];
  /** Charts that show how it should look. */
  examples: Screenshot[];
};

function requireSetup(setupId: number): typeof setups.$inferSelect {
  const row = getDb().select().from(setups).where(eq(setups.id, setupId)).get();
  if (!row) throw notFound("Unknown setup.");
  return row;
}

export const setupExists = (setupId: number): boolean => getDb().select({ id: setups.id }).from(setups).where(eq(setups.id, setupId)).get() !== undefined;

export function getSetup(setupId: number): SetupView {
  const { id: rowId, name: called, side, idea, archived } = requireSetup(setupId);
  const conditions = conditionsOf(setupId);
  const counts = new Map(
    conditions.length === 0
      ? []
      : getDb()
          .select({ id: tradeConditions.conditionId, there: sql<number>`sum(${tradeConditions.met})`, checked: sql<number>`count(*)` })
          .from(tradeConditions)
          .innerJoin(trades, and(eq(trades.id, tradeConditions.tradeId), sql`${trades.deletedAt} is null`, eq(trades.setupId, setupId)))
          .where(inArray(tradeConditions.conditionId, conditions.map((one) => one.id)))
          .groupBy(tradeConditions.conditionId)
          .all()
          .map((row) => [row.id, row] as const),
  );
  return {
    id: rowId,
    name: called,
    side,
    idea,
    archived,
    conditions: conditions.map((one) => ({ ...one, there: counts.get(one.id)?.there ?? 0, checked: counts.get(one.id)?.checked ?? 0 })),
    examples: screenshotsOf({ setupId }),
  };
}

const conditionText = z.string().trim().min(1, "Write the condition.").max(CONDITION_MAX);

export const setupPatch = z.strictObject({
  id,
  name: name.optional().describe("A new name. Its trades follow."),
  idea: z.string().trim().max(TEXT_MAX).nullable().optional().describe("What it is and why it works, in Egor's words. null or empty clears it."),
  conditions: z
    .array(z.strictObject({ id: id.optional().describe("One it has already, to keep its marks when it's reworded or moved."), text: conditionText }))
    .max(CONDITIONS_MAX)
    .optional()
    .describe("Everything that has to be there before it's taken, in order. It replaces the list: one left out goes, and trades that were marked by it keep their other marks."),
});

export function updateSetup(input: z.input<typeof setupPatch>): SetupView {
  const { id: setupId, conditions, ...changes } = defined(parseInput(setupPatch, input));
  if (!conditions && Object.keys(changes).length === 0) throw invalid("Nothing to change.");
  return getDb().transaction((tx) => {
    requireSetup(setupId);
    if (changes.name) {
      const taken = tx.select({ id: setups.id }).from(setups).where(and(sql`lower(${setups.name}) = lower(${changes.name})`, ne(setups.id, setupId))).get();
      if (taken) throw new ServiceError("conflict", `There's already one called “${changes.name}”.`);
    }
    if (Object.keys(changes).length > 0) tx.update(setups).set({ ...changes, ...("idea" in changes && { idea: changes.idea || null }) }).where(eq(setups.id, setupId)).run();
    if (conditions) saveConditions(setupId, conditions);
    return getSetup(setupId);
  });
}

function saveConditions(setupId: number, given: { id?: number; text: string }[]): void {
  const words = given.map((one) => one.text.toLowerCase());
  const twice = given.find((_, i) => words.indexOf(words[i]) !== i);
  if (twice) throw invalid(`“${twice.text}” is there twice.`);
  const db = getDb();
  const known = db.select().from(setupConditions).where(eq(setupConditions.setupId, setupId)).orderBy(asc(setupConditions.id)).all();
  db.update(setupConditions).set({ archived: true }).where(eq(setupConditions.setupId, setupId)).run();
  given.forEach(({ id: conditionId, text }, position) => {
    if (conditionId !== undefined && !known.some((one) => one.id === conditionId)) throw notFound("Unknown condition.");
    // The same words again bring back the one that had them, with its marks.
    const row = conditionId ?? known.find((one) => one.text.toLowerCase() === text.toLowerCase() && !given.some((other) => other.id === one.id))?.id;
    if (row === undefined) db.insert(setupConditions).values({ setupId, text, position }).run();
    else db.update(setupConditions).set({ text, position, archived: false }).where(eq(setupConditions.id, row)).run();
  });
}

export function addSetupExample(setupId: number, image: NewImage): void {
  requireSetup(setupId);
  attachImages({ setupId }, [image]);
}

/** How many of its latest trades its page lists. */
const TRADES_SHOWN = 10;
/** Before any trade. */
const EVER = "2000-01-01";

/** What it came to, over all its trades of one side: real ones on Solana, and those of the journal's mode on futures and forex. */
export function setupResults(setup: Pick<SetupView, "name">, side: TradingSide): { stats: StatsResult; trades: TradeRow[] } {
  const filter = { from: EVER, side, kind: side === "solana" ? ("live" as const) : currentTradingMode(), setup: setup.name };
  return { stats: getTradingStats(filter), trades: listTrades({ ...filter, limit: TRADES_SHOWN }).trades };
}
