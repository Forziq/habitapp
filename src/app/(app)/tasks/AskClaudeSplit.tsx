"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { RunButton } from "@/components/Ai";
import { Button } from "@/components/Button";
import { useToast } from "@/components/Toast";
import { cancelSplit, queueSplit } from "@/server/actions/capture";
import type { TaskItem } from "@/server/services/tasks";

/** Queues the task for Claude to break into steps; Claude does it when asked to do the AI tasks. */
export function AskClaudeSplit({ task }: { task: TaskItem }) {
  const toast = useToast();
  const [queued, setQueued] = useState(task.splitQueued);
  const [shownFor, setShownFor] = useState(task.splitQueued);
  const [busy, setBusy] = useState(false);
  // Follows the server once it has caught up (Claude did it, or it was cancelled elsewhere).
  if (shownFor !== task.splitQueued) {
    setShownFor(task.splitQueued);
    setQueued(task.splitQueued);
  }
  if (task.completed) return null;

  async function run() {
    if (busy) return;
    setBusy(true);
    const result = await (queued ? cancelSplit(task.id) : queueSplit(task.id));
    setBusy(false);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    setQueued(!queued);
  }

  if (!queued) {
    return (
      <Button variant="quiet" onClick={run} disabled={busy} className="w-full">
        <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5" />
        Ask Claude to split
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div role="status" className="flex min-h-12 items-center gap-2.5 rounded-button border border-accent bg-accent-soft pl-4 pr-1">
        <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5" />
        <p className="flex-1 font-medium">Queued for Claude</p>
        <Button variant="ghost" size="small" onClick={run} disabled={busy}>Cancel</Button>
      </div>
      <RunButton job={{ type: "split_task", targetId: task.id }} />
    </div>
  );
}
