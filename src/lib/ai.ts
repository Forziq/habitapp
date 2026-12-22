// The OpenRouter buttons: an optional second way to do a queued AI job, and pasted text → tasks.
import { AI_JOB_TYPES, type AiJobType } from "./ai-queue";

/** What a call was for. */
export const AI_USES = [...AI_JOB_TYPES, "paste"] as const;
export type AiUse = (typeof AI_USES)[number];

export const PASTE_MAX_LENGTH = 20_000;
export const PASTE_MAX_TASKS = 50;
/** The monthly cap Egor can set, in US dollars. */
export const CAP_RANGE = { min: 1, max: 100 };

const MICROS = 1_000_000;

export type AiStatus = {
  /** The server has a key. Without one nothing about OpenRouter is shown. */
  available: boolean;
  on: boolean;
  /** The buttons show: on, with a model, and under the cap. */
  ready: boolean;
  model: string | null;
  /** This calendar month, in millionths of a US dollar. */
  spentMicros: number;
  capCents: number;
  /** What a call has cost on average lately, or null before the first. */
  averageMicros: number | null;
};

/** A queued job, by what it works on. */
export type JobRef = { type: AiJobType; targetId: number };

export const capMicros = (capCents: number) => capCents * (MICROS / 100);
export const dollarsToMicros = (dollars: number) => Math.round(dollars * MICROS);

/** "$1.84", and "$0.0004" for less than a cent. */
export function formatDollars(micros: number): string {
  const digits = micros > 0 && micros < MICROS / 100 ? 4 : 2;
  return `$${(micros / MICROS).toFixed(digits)}`;
}
