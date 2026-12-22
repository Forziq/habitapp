// The guard in front of OpenRouter: Egor's switch, his monthly cap, and what has been spent.
import { desc, eq, gte, sum } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { aiUsage, settings } from "@/db/schema";
import { CAP_RANGE, capMicros, type AiStatus, type AiUse } from "@/lib/ai";
import { dublinInstant, dublinParts } from "@/lib/day";
import { env } from "@/server/env";
import { askOpenRouter, type Question } from "@/server/openrouter";
import { invalid, parseInput, ServiceError } from "./errors";
import { settingsFor } from "./settings";
import { defined } from "./validation";

const AVERAGE_OF = 20;

const aiSettingsInput = z.strictObject({
  on: z.boolean().optional(),
  capCents: z
    .number()
    .int()
    .min(CAP_RANGE.min * 100, `Use $${CAP_RANGE.min} to $${CAP_RANGE.max}.`)
    .max(CAP_RANGE.max * 100, `Use $${CAP_RANGE.min} to $${CAP_RANGE.max}.`)
    .optional(),
});
export type AiSettingsInput = z.input<typeof aiSettingsInput>;

/** Only the app can change these: they decide what is spent, so no token may. */
export function setAiSettings(userId: number, input: AiSettingsInput): void {
  const { on, capCents } = parseInput(aiSettingsInput, input);
  if (on && !env.openRouterKey) throw invalid("There’s no OpenRouter key on the server yet.");
  settingsFor(userId);
  const values = defined({ aiOn: on, aiCapCents: capCents });
  if (Object.keys(values).length > 0) getDb().update(settings).set(values).where(eq(settings.userId, userId)).run();
}

function spentThisMonth(now: Date): number {
  const start = dublinInstant(`${dublinParts(now).date.slice(0, 7)}-01`, "00:00");
  return Number(getDb().select({ total: sum(aiUsage.costMicros) }).from(aiUsage).where(gte(aiUsage.at, start)).get()?.total ?? 0);
}

export function aiStatus(now = new Date()): AiStatus {
  const row = getDb().select({ on: settings.aiOn, capCents: settings.aiCapCents }).from(settings).get();
  const available = env.openRouterKey !== null;
  const on = available && (row?.on ?? false);
  const capCents = row?.capCents ?? 500;
  const spentMicros = spentThisMonth(now);
  const latest = getDb().select({ cost: aiUsage.costMicros }).from(aiUsage).orderBy(desc(aiUsage.id)).limit(AVERAGE_OF).all();
  return {
    available,
    on,
    ready: on && env.openRouterModel !== null && spentMicros < capMicros(capCents),
    model: available ? env.openRouterModel : null,
    spentMicros,
    capCents,
    averageMicros: latest.length ? Math.round(latest.reduce((total, { cost }) => total + cost, 0) / latest.length) : null,
  };
}

/** The key and model to use now. Throws when Egor has it off, or the month's money is gone. */
export function requireReady(): { key: string; model: string } {
  const { on, ready } = aiStatus();
  const key = env.openRouterKey;
  const model = env.openRouterModel;
  if (!on || !key) throw new ServiceError("forbidden", "OpenRouter is switched off in Settings.");
  if (!model) throw new ServiceError("conflict", "No model is set on the server yet.");
  if (!ready) throw new ServiceError("conflict", "This month’s limit is reached. The queue still works.");
  return { key, model };
}

/** The question before this one, answered or not. */
let last: Promise<unknown> = Promise.resolve();

/** Asks one question at a time, so two at once can't both slip under the cap, and writes down what it cost. */
export function ask<S extends z.ZodType>(use: AiUse, question: Question & { schema: S }): Promise<z.output<S>> {
  const answer = last.then(() => askNow(use, question));
  last = answer.catch(() => {});
  return answer;
}

async function askNow<S extends z.ZodType>(use: AiUse, question: Question & { schema: S }): Promise<z.output<S>> {
  const { key, model } = requireReady();
  const { json, costMicros } = await askOpenRouter(key, model, question);
  getDb().insert(aiUsage).values({ at: new Date(), kind: use, model, costMicros }).run();
  const answer = question.schema.safeParse(json);
  if (!answer.success) throw new ServiceError("conflict", "The answer couldn’t be used. Try again.");
  return answer.data;
}
