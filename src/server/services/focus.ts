// The focus timer and "I'm stuck" (§3). The timer runs on the server, so closing the app doesn't stop it.
import { and, asc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { focusSessions, stuckLogs, tasks, type FocusSession } from "@/db/schema";
import { DEFAULT_PRESET, FOCUS_PRESETS, STUCK_REASONS, focusEndsAt, focusLeft, focusMinutes, stuckOffers, type StuckReason } from "@/lib/focus";
import { invalid, notFound, parseInput } from "./errors";
import { isOpenTask, requireTaskItem, type TaskItem } from "./tasks";
import { currentDayRange } from "./settings";
import { id } from "./validation";

export type RunningFocus = {
  id: number;
  taskId: number | null;
  /** The task's title, or null for a session without one. */
  taskTitle: string | null;
  startedAt: string;
  preset: number;
  /** When it ends by itself; while paused, when it would if it carried on now. */
  endsAt: string;
  paused: boolean;
  secondsLeft: number;
};

export type FocusState = {
  running: RunningFocus | null;
  /** Whole minutes of the sessions that started in today's app day and have ended. */
  minutesToday: number;
};

export type FocusSessionItem = { id: number; taskId: number | null; startedAt: string; preset: number; minutes: number };

export const focusStartInput = z.strictObject({
  taskId: id.optional().describe("The task to focus on. Leave it out for a session without one."),
  preset: z
    .number()
    .int()
    .refine((n) => (FOCUS_PRESETS as readonly number[]).includes(n), `Pick ${FOCUS_PRESETS.join(", ")} minutes.`)
    .default(DEFAULT_PRESET)
    .describe(`Minutes: ${FOCUS_PRESETS.join(", ")}. ${DEFAULT_PRESET} if left out ("just ${DEFAULT_PRESET} minutes").`),
});

export const stuckInput = z.strictObject({
  taskId: id,
  reason: z.enum(STUCK_REASONS).describe("bored, overwhelmed, unclear or tired."),
});

const isRunning = isNull(focusSessions.endedAt);

function endSession(row: FocusSession, minutes: number, endedAt: Date): FocusSession {
  return getDb().update(focusSessions).set({ minutes, endedAt, pausedAt: null }).where(eq(focusSessions.id, row.id)).returning().get();
}

/** Sessions whose time is up end by themselves, with their whole preset. One left paused since before today ends where it was paused. */
function closeFinished(now: Date): void {
  const { start } = currentDayRange(now);
  for (const row of getDb().select().from(focusSessions).where(isRunning).all()) {
    if (row.pausedAt) {
      if (row.pausedAt < start) endSession(row, focusMinutes(row, row.pausedAt), row.pausedAt);
    } else if (focusLeft(row, now) === 0) endSession(row, row.preset, focusEndsAt(row, now));
  }
}

function runningRow(): FocusSession | undefined {
  return getDb().select().from(focusSessions).where(isRunning).orderBy(asc(focusSessions.id)).get();
}

function itemOf(row: FocusSession): FocusSessionItem {
  return { id: row.id, taskId: row.taskId, startedAt: row.startedAt.toISOString(), preset: row.preset, minutes: row.minutes ?? 0 };
}

export function focusState(now = new Date()): FocusState {
  closeFinished(now);
  const row = runningRow();
  const title = row?.taskId ? getDb().select({ title: tasks.title }).from(tasks).where(eq(tasks.id, row.taskId)).get()?.title ?? null : null;
  const { start, end } = currentDayRange(now);
  const total = getDb()
    .select({ value: sql<number>`coalesce(sum(${focusSessions.minutes}), 0)` })
    .from(focusSessions)
    .where(and(isNotNull(focusSessions.endedAt), gte(focusSessions.startedAt, start), lt(focusSessions.startedAt, end)))
    .get()!.value;
  return {
    running: row
      ? {
          id: row.id,
          taskId: row.taskId,
          taskTitle: title,
          startedAt: row.startedAt.toISOString(),
          preset: row.preset,
          endsAt: focusEndsAt(row, now).toISOString(),
          paused: row.pausedAt !== null,
          secondsLeft: Math.ceil(focusLeft(row, now) / 1000),
        }
      : null,
    minutesToday: total,
  };
}

/** Starts a session. Only one runs at a time. */
export function startFocus(input: z.input<typeof focusStartInput>, now = new Date()): FocusState {
  const { taskId, preset } = parseInput(focusStartInput, input);
  closeFinished(now);
  if (runningRow()) throw invalid("A focus session is already running.");
  if (taskId !== undefined && !isOpenTask(taskId)) throw notFound("Unknown task, or it's done.");
  getDb().insert(focusSessions).values({ taskId: taskId ?? null, startedAt: now, preset }).run();
  return focusState(now);
}

function requireRunning(now: Date): FocusSession {
  closeFinished(now);
  const row = runningRow();
  if (!row) throw invalid("No focus session is running.");
  return row;
}

/** Stops the clock until it's resumed. Pausing a paused session changes nothing. */
export function pauseFocus(now = new Date()): FocusState {
  const row = requireRunning(now);
  if (!row.pausedAt) getDb().update(focusSessions).set({ pausedAt: now }).where(eq(focusSessions.id, row.id)).run();
  return focusState(now);
}

export function resumeFocus(now = new Date()): FocusState {
  const row = requireRunning(now);
  if (row.pausedAt) {
    const pausedMs = row.pausedMs + Math.max(0, now.getTime() - row.pausedAt.getTime());
    getDb().update(focusSessions).set({ pausedAt: null, pausedMs }).where(eq(focusSessions.id, row.id)).run();
  }
  return focusState(now);
}

/** Ends the running session early, keeping its whole minutes. With save false they're thrown away. */
export function stopFocus(save = true, now = new Date()): { session: FocusSessionItem; state: FocusState } {
  const row = requireRunning(now);
  const ended = endSession(row, save ? focusMinutes(row, now) : 0, now);
  return { session: itemOf(ended), state: focusState(now) };
}

export type StuckResult = {
  task: TaskItem;
  reason: StuckReason;
  /** What the app offers next: "Ask Claude to split" and "Set energy to Low". */
  offers: { split: boolean; lowEnergy: boolean };
};

/** Records "I'm stuck" on a task, and says what can help. */
export function logStuck(input: z.input<typeof stuckInput>, now = new Date()): StuckResult {
  const { taskId, reason } = parseInput(stuckInput, input);
  const task = requireTaskItem(taskId);
  getDb().insert(stuckLogs).values({ taskId, reason, at: now }).run();
  return { task, reason, offers: stuckOffers(reason) };
}
