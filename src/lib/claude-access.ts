// Settings → Integrations has a switch per module. A module that is off refuses Claude's tools.

/** Modules with tools so far. People join as their phase adds them. */
export const CLAUDE_MODULES = ["habits", "tasks", "sleep", "trading", "money", "goals", "brain", "journal"] as const;
export type ClaudeModule = (typeof CLAUDE_MODULES)[number];

export const MODULE_LABELS: Record<ClaudeModule, string> = { habits: "Habits", tasks: "Tasks", sleep: "Sleep", trading: "Trading", money: "Money", goals: "Goals", brain: "Brain", journal: "Journal" };

export function accessOffMessage(module: ClaudeModule): string {
  return `Claude's access to ${MODULE_LABELS[module]} is switched off. Egor can switch it on in Settings → Integrations.`;
}
