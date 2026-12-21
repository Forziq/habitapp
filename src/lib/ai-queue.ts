// Work queued for Claude. Claude picks it up through MCP; nothing runs by itself.

export const AI_JOB_TYPES = ["split_task", "tag_energy", "sort_inbox", "review_trade"] as const;
export type AiJobType = (typeof AI_JOB_TYPES)[number];

/** queued and claimed are open: only one open job per type and target. */
export const AI_JOB_STATUSES = ["queued", "claimed", "done", "dismissed"] as const;
export type AiJobStatus = (typeof AI_JOB_STATUSES)[number];
export const OPEN_STATUSES = ["queued", "claimed"] as const satisfies readonly AiJobStatus[];

export const AI_JOB_TARGETS = ["tasks", "inbox_items", "trades"] as const;
export type AiJobTarget = (typeof AI_JOB_TARGETS)[number];

/** The table each type works on. */
export const TARGET_OF: Record<AiJobType, AiJobTarget> = {
  split_task: "tasks",
  tag_energy: "tasks",
  sort_inbox: "inbox_items",
  review_trade: "trades",
};

/** What Claude is asked to do, sent with the job. */
export const INSTRUCTIONS: Record<AiJobType, string> = {
  split_task:
    "Split the task into 3 to 7 small, concrete steps, each one a few minutes of work and starting with a verb. Then call complete_ai_job with subtasks. The steps are added after any the task already has.",
  tag_energy: "Say how much energy the task takes: low (easy, fine when tired), okay or high (needs a fresh head). Then call complete_ai_job with energy.",
  sort_inbox:
    "Decide where the captured note belongs: a task (give a short title and, if it says when, dueDate/dueTime), a trade note, brain (an idea or something to remember) or deleted (nothing worth keeping). Then call complete_ai_job with destination.",
  review_trade:
    "Review the trade like a trading coach: look at the numbers, the screenshots, Egor's comments and the rules he marked. The images are trade.screenshots in order (the first 8), and a screenshot's note is what Egor says about that one. trade.kind says if it was live, paper (a demo account) or a backtest (practice on past charts): for practice, judge the setup, the entry, the stop and the plan, not the money. trade.pips is there for forex. If trade.claude is already filled in, Egor has added something since your last review: yours replaces it, so keep what still holds. Write claudeNotes (a few short paragraphs: what happened, what was done well, what to change) and claudeFlags (short factual problems, e.g. \"no stop recorded\", \"screenshot shows entry before the candle closed\"). Add claudeAddition only for facts worth keeping in the trade's description. Never rewrite Egor's own words. If something can only be answered by Egor, ask him in the chat first and complete the job after he answers.",
};

export const TYPE_LABELS: Record<AiJobType, string> = {
  split_task: "Split a task",
  tag_energy: "Tag energy",
  sort_inbox: "Sort the inbox",
  review_trade: "Review a trade",
};
