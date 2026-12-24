import { AskClaude } from "@/components/AskClaude";
import { cancelSplit, queueSplit } from "@/server/actions/capture";
import type { TaskItem } from "@/server/services/tasks";

/** Queues the task for Claude to break into steps; Claude does it when asked to do the AI tasks. */
export function AskClaudeSplit({ task }: { task: TaskItem }) {
  if (task.completed) return null;
  return <AskClaude label="Ask Claude to split" queued={task.splitQueued} job={{ type: "split_task", targetId: task.id }} onAsk={() => queueSplit(task.id)} onCancel={() => cancelSplit(task.id)} />;
}
