// The ready-made iPhone shortcuts: scripts/build-shortcuts.ts writes their files, Settings offers them.

export const IPHONE_SHORTCUTS = [
  { file: "log-habit", name: "Log habit", does: "Say a habit and it’s ticked" },
  { file: "add-task", name: "Add task", does: "Say a task, with its day and time" },
  { file: "whats-left", name: "What’s left", does: "Reads out what’s still to do today" },
  { file: "bedtime", name: "Bedtime", does: "Pick one of two alarms, both on whole sleep cycles" },
  { file: "send-health", name: "Send Health to Habit", does: "Ticks habits from your steps" },
] as const;
export type IphoneShortcut = (typeof IPHONE_SHORTCUTS)[number];

/**
 * Its file on this site. It holds no secret: it asks for the token when it's added.
 * Link to the file itself: iOS turned down shortcuts://import-shortcut with this address ("The shortcut URL provided was invalid").
 */
export const shortcutPath = (file: string) => `/shortcuts/${file}.shortcut`;
