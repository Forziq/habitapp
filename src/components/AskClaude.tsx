"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { JobRef } from "@/lib/ai";
import type { ActionResult } from "@/server/actions/result";
import { RunButton } from "./Ai";
import { Button } from "./Button";
import { useToast } from "./Toast";

/** A button that queues something for Claude and, while it waits, says so and takes it back. */
export function AskClaude({ label, queued: saved, closed, job, onAsk, onCancel }: {
  /** What it asks for: "Ask Claude to split". */
  label: string;
  queued: boolean;
  /** Claude's reason, when it closed the last one without doing it. */
  closed?: string | null;
  /** null until it's queued, when what it works on isn't there before. */
  job: JobRef | null;
  onAsk: () => Promise<ActionResult>;
  onCancel: () => Promise<ActionResult>;
}) {
  const toast = useToast();
  const [queued, setQueued] = useState(saved);
  const [shownFor, setShownFor] = useState(saved);
  const [busy, setBusy] = useState(false);
  // Follows the server once it has caught up (Claude did it, or it was cancelled elsewhere).
  if (shownFor !== saved) {
    setShownFor(saved);
    setQueued(saved);
  }

  async function run() {
    if (busy) return;
    setBusy(true);
    const result = await (queued ? onCancel() : onAsk()).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    setQueued(!queued);
  }

  if (!queued) {
    return (
      <div className="flex flex-col gap-2">
        <Button variant="quiet" onClick={run} disabled={busy} className="w-full px-3! whitespace-normal!">
          <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
          {label}
        </Button>
        {closed && <p className="text-small px-1 text-ink-2 wrap-anywhere">Claude closed it: {closed}</p>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div role="status" className="flex min-h-12 items-center gap-2.5 rounded-button border border-accent bg-accent-soft pl-4 pr-1">
        <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />
        <p className="min-w-0 flex-1 font-medium"><span className="sr-only">{label}: </span>Queued for Claude</p>
        <Button variant="ghost" size="small" onClick={run} disabled={busy} className="text-ink!">Cancel</Button>
      </div>
      {job && <RunButton job={job} />}
    </div>
  );
}
