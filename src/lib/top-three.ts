import { sortByEnergy, type Energy } from "./energy";

/** A day has at most this many. */
export const TOP_MAX = 3;

type Rankable = { completed: boolean; energy: Energy | null };

/**
 * The day's Top 3: what Egor chose, or without a choice the first three due by then. A ticked one
 * keeps its place, so finishing something never pulls in more work.
 */
export function pickTop<T>(chosen: readonly T[], due: readonly T[]): { tasks: T[]; chosen: boolean } {
  return chosen.length > 0 ? { tasks: chosen.slice(0, TOP_MAX), chosen: true } : { tasks: due.slice(0, TOP_MAX), chosen: false };
}

/** Open ones first, those that match the energy leading; done ones sink to the end. */
export function orderTop<T extends Rankable>(tasks: readonly T[], level: Energy | null): T[] {
  return [...sortByEnergy(tasks.filter((t) => !t.completed), level), ...tasks.filter((t) => t.completed)];
}

/** The one to start with, when it suits the energy that was set. */
export function isBestNow(task: Rankable, index: number, level: Energy | null): boolean {
  return index === 0 && level !== null && !task.completed && (task.energy ?? "okay") === level;
}
