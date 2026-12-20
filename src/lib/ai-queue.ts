// Work queued for Claude. Claude picks it up through MCP; nothing runs by itself.

export const AI_JOB_TYPES = ["split_task", "tag_energy", "sort_inbox"] as const;
export type AiJobType = (typeof AI_JOB_TYPES)[number];

/** queued and claimed are open: only one open job per type and target. */
export const AI_JOB_STATUSES = ["queued", "claimed", "done", "dismissed"] as const;
export type AiJobStatus = (typeof AI_JOB_STATUSES)[number];
export const OPEN_STATUSES = ["queued", "claimed"] as const satisfies readonly AiJobStatus[];

export const AI_JOB_TARGETS = ["tasks", "inbox_items"] as const;
export type AiJobTarget = (typeof AI_JOB_TARGETS)[number];

/** The table each type works on. */
export const TARGET_OF: Record<AiJobType, AiJobTarget> = {
  split_task: "tasks",
  tag_energy: "tasks",
  sort_inbox: "inbox_items",
};

/** What Claude is asked to do, sent with the job. */
export const INSTRUCTIONS: Record<AiJobType, string> = {
  split_task:
    "Split the task into 3 to 7 small, concrete steps, each one a few minutes of work and starting with a verb. Then call complete_ai_job with subtasks. The steps are added after any the task already has.",
  tag_energy: "Say how much energy the task takes: low (easy, fine when tired), okay or high (needs a fresh head). Then call complete_ai_job with energy.",
  sort_inbox:
    "Decide where the captured note belongs: a task (give a short title and, if it says when, dueDate/dueTime), a trade note, brain (an idea or something to remember) or deleted (nothing worth keeping). Then call complete_ai_job with destination.",
};

export const TYPE_LABELS: Record<AiJobType, string> = {
  split_task: "Split a task",
  tag_energy: "Tag energy",
  sort_inbox: "Sort the inbox",
};
