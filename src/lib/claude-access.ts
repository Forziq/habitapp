// Settings → Integrations has a switch per module. A module that is off refuses Claude's tools.

import type { Pattern } from "./reviews";

export const CLAUDE_MODULES = ["habits", "tasks", "sleep", "trading", "money", "goals", "brain", "people", "journal", "parcels"] as const;
export type ClaudeModule = (typeof CLAUDE_MODULES)[number];

export const MODULE_LABELS: Record<ClaudeModule, string> = { habits: "Habits", tasks: "Tasks", sleep: "Sleep", trading: "Trading", money: "Money", goals: "Goals", brain: "Brain", people: "People", journal: "Journal", parcels: "Parcels" };

export function accessOffMessage(module: ClaudeModule): string {
  return `Claude's access to ${MODULE_LABELS[module]} is switched off. Egor can switch it on in Settings → Integrations.`;
}

/** The switches that a pattern's figures fall under. */
export const PATTERN_MODULES: Record<Pattern["kind"], ClaudeModule[]> = { weekday: ["habits"], most_days: ["habits"], after_skip: ["habits"], pushed_back: ["tasks"], short_nights: ["habits", "sleep"], low_mood: ["trading"], spending: ["money"], stuck: ["tasks"] };
