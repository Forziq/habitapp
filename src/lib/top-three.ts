/** A day has at most this many. */
export const TOP_MAX = 3;

/**
 * The day's Top 3: what Egor chose, or without a choice the first three due by then. A ticked one
 * keeps its place, so finishing something never pulls in more work.
 */
export function pickTop<T>(chosen: readonly T[], due: readonly T[]): { tasks: T[]; chosen: boolean } {
  return chosen.length > 0 ? { tasks: chosen.slice(0, TOP_MAX), chosen: true } : { tasks: due.slice(0, TOP_MAX), chosen: false };
}

/** Open ones first, done ones at the end. */
export function orderTop<T extends { completed: boolean }>(tasks: readonly T[]): T[] {
  return [...tasks.filter((task) => !task.completed), ...tasks.filter((task) => task.completed)];
}
