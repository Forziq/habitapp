// When to wear what (wear_perfumes): one job for all the bottles he owns or wants to try, so Claude can compare them.
// His ticks always win. What Claude ticks stays apart until he makes it his, and a tick it doubts becomes a question.
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { perfumes, type Perfume } from "@/db/schema";
import { PERFUME_SHELF } from "@/lib/ai-queue";
import { ADVICE_MAX, chipsOf, isWorn, SHELVES } from "@/lib/perfumes";
import { stoppedJobs, targetsWithOpenJob } from "./ai-queue-rows";
import { invalid } from "./errors";
import { asWritten, chip, hasNotes, listPerfumes, setOriginal, type PerfumeView } from "./perfumes";
import { id } from "./validation";

const QUESTION_MAX = 300;
const MAX_WHENS = 20;

/** What Claude answers with, a perfume each. */
export const wearAnswers = z
  .array(
    z.strictObject({
      id,
      advice: z.string().trim().min(1).max(ADVICE_MAX).describe("When to wear it best, in two or three short sentences."),
      when: z.array(chip).max(MAX_WHENS).describe("Every category that suits it."),
      question: z.strictObject({ tick: chip.describe("The tick of his you doubt."), text: z.string().trim().min(1).max(QUESTION_MAX) }).optional(),
      originalId: id.optional().describe("Only when inspiredBy is null and one of wear.originals is its original."),
    }),
  )
  .max(200);

const worn = z.object({
  id,
  title: z.string(),
  shelf: z.enum(SHELVES),
  hasNotes: z.boolean().describe("false: its notes aren't known, so it may be left out."),
  ticks: z.array(z.string()).describe("His own."),
  yours: z.array(z.string()).describe("What you ticked before. He hasn't made it his."),
  refused: z.array(z.string()),
  settled: z.array(z.string()).describe("Ticks you asked about and he kept."),
  advice: z.string().describe("What you wrote before."),
  essenceVault: z.boolean(),
  inspiredBy: z.string().nullable(),
});
export const wearForJob = z.object({
  categories: z.array(z.string()),
  perfumes: z.array(worn),
  originals: z.array(z.object({ id, title: z.string(), house: z.string() })).describe("What an Essence Vault one may be inspired by."),
});
export type WearForJob = z.output<typeof wearForJob>;

const wornNow = (all: PerfumeView[]) => all.filter(({ shelf }) => isWorn(shelf));

export function wearJob(): WearForJob {
  const all = listPerfumes();
  return {
    categories: chipsOf(all).wear,
    perfumes: wornNow(all).map((one) => ({
      id: one.id, title: one.title, shelf: one.shelf, hasNotes: hasNotes(one), ticks: one.wear, yours: one.wearByClaude, refused: one.wearRefused, settled: one.wearSettled, advice: one.wearAdvice,
      essenceVault: one.vault, inspiredBy: all.find(({ id: other }) => other === one.originalId)?.title ?? null,
    })),
    originals: all.filter(({ vault }) => !vault).map(({ id: perfumeId, title, house }) => ({ id: perfumeId, title, house })),
  };
}

/** For the queue's row. */
export function wearSummary(): string {
  const count = wornNow(listPerfumes()).length;
  return `${count} ${count === 1 ? "perfume" : "perfumes"} on Own it and To try`;
}
export const hasWorn = (): boolean => wornNow(listPerfumes()).length > 0;

/** Whether it's in Claude's queue, and Claude's reason when it closed the last one without doing it. */
export function wearQueue(): { queued: boolean; closed: string | null } {
  const stopped = stoppedJobs("wear_perfumes", "perfume_shelf", [PERFUME_SHELF]).get(PERFUME_SHELF);
  return { queued: targetsWithOpenJob("wear_perfumes", "perfume_shelf", [PERFUME_SHELF]).size > 0, closed: stopped?.by === "claude" ? stopped.reason : null };
}

/** Writes what Claude answered. Call inside a transaction. */
export function adviseWear(answers: z.output<typeof wearAnswers>): { advised: number; asked: number } {
  const here = new Map(wornNow(listPerfumes()).map((one) => [one.id, one]));
  const answered = new Set(answers.map((one) => one.id));
  if (answered.size < answers.length) throw invalid("Send each perfume once.");
  const missing = [...here.values()].filter((one) => hasNotes(one) && !answered.has(one.id));
  if (missing.length > 0) throw invalid(`Still missing: ${missing.map(({ id: perfumeId, title }) => `${title} (id ${perfumeId})`).join(", ")}.`);
  for (const { id: perfumeId, advice, when, question, originalId } of answers) {
    const perfume = here.get(perfumeId);
    if (!perfume) throw invalid(`Perfume ${perfumeId} isn’t on Own it or To try.`);
    const [tick] = question ? asWritten("wear", [question.tick]) : [];
    if (tick && !perfume.wear.includes(tick)) throw invalid(`${tick} isn’t one of his ticks on ${perfume.title}, so there’s nothing to ask.`);
    if (tick && perfume.wearSettled.includes(tick)) throw invalid(`He kept ${tick} on ${perfume.title} after you asked: don’t ask again.`);
    const refused = perfume.wearRefused.map((one) => one.toLowerCase());
    const change: Partial<Perfume> = {
      wearAdvice: advice,
      wearByClaude: asWritten("wear", when).filter((one) => !perfume.wear.includes(one) && !refused.includes(one.toLowerCase())),
      wearQuestion: question && tick ? { tick, text: question.text } : null,
    };
    getDb().update(perfumes).set(change).where(eq(perfumes.id, perfumeId)).run();
    if (originalId !== undefined && perfume.originalId === null) setOriginal(perfumeId, originalId);
  }
  return { advised: answers.length, asked: answers.filter(({ question }) => question).length };
}
