// The energy selector on Today (§3): every change is recorded silently, nothing asks for it.
import { and, desc, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { energyLog } from "@/db/schema";
import { ENERGY_LEVELS, type Energy } from "@/lib/energy";
import { parseInput } from "./errors";
import { currentDayRange } from "./settings";

export type EnergyState = {
  /** Set today, or null: tasks then keep their order. */
  level: Energy | null;
  /** When it was set (ISO 8601), or null. */
  at: string | null;
};

/** Today's energy: the last change in the current app day. */
export function currentEnergy(now = new Date()): EnergyState {
  const { start, end } = currentDayRange(now);
  const row = getDb()
    .select()
    .from(energyLog)
    .where(and(gte(energyLog.at, start), lt(energyLog.at, end)))
    .orderBy(desc(energyLog.at), desc(energyLog.id))
    .get();
  return { level: row?.level ?? null, at: row?.at.toISOString() ?? null };
}

/** Records a change. Picking the level it already is records nothing. */
export function setEnergyLevel(level: Energy, now = new Date()): EnergyState {
  const value = parseInput(z.enum(ENERGY_LEVELS), level);
  const current = currentEnergy(now);
  if (current.level === value) return current;
  getDb().insert(energyLog).values({ at: now, level: value }).run();
  return { level: value, at: now.toISOString() };
}
