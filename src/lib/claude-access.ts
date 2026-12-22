// Settings → Integrations has a switch per module. A module that is off refuses Claude's tools.

/** Modules with tools so far. People, Brain and Goals join as their phases add them. */
export const CLAUDE_MODULES = ["habits", "tasks", "sleep", "trading", "money", "journal"] as const;
export type ClaudeModule = (typeof CLAUDE_MODULES)[number];

export const MODULE_LABELS: Record<ClaudeModule, string> = { habits: "Habits", tasks: "Tasks", sleep: "Sleep", trading: "Trading", money: "Money", journal: "Journal" };

export function accessOffMessage(module: ClaudeModule): string {
  return `Claude's access to ${MODULE_LABELS[module]} is switched off. Egor can switch it on in Settings → Integrations.`;
}
