// Captured notes wait in the Inbox until they are sorted.

/** task: became a task. trade_note: kept for the trading journal. brain: an idea or memory for Brain. person: a fact about someone. */
export const INBOX_DESTINATIONS = ["task", "trade_note", "brain", "person", "deleted"] as const;
export type InboxDestination = (typeof INBOX_DESTINATIONS)[number];

export const CAPTURE_MAX_LENGTH = 2000;

export const DESTINATION_LABELS: Record<InboxDestination, string> = {
  task: "Task",
  trade_note: "Trade note",
  brain: "Brain",
  person: "Person",
  deleted: "Deleted",
};
