// Energy (§3, §4): how much a task takes, and how Egor feels now. Untagged tasks count as okay.

export const ENERGY_LEVELS = ["low", "okay", "high"] as const;
export type Energy = (typeof ENERGY_LEVELS)[number];

export const ENERGY_LABELS: Record<Energy, string> = { low: "Low", okay: "Okay", high: "High" };

/**
 * Tasks that match the energy come first, the rest keep their order. Untagged tasks count as okay.
 * With no energy set, the order is left alone.
 */
export function sortByEnergy<T extends { energy: Energy | null }>(tasks: readonly T[], level: Energy | null): T[] {
  if (level === null) return [...tasks];
  const matches = (task: T) => (task.energy ?? "okay") === level;
  return [...tasks.filter(matches), ...tasks.filter((task) => !matches(task))];
}
