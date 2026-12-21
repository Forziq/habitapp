"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { STUCK_LABELS, STUCK_REASONS, type StuckReason } from "@/lib/stuck";
import { queueSplit } from "@/server/actions/capture";
import { logStuck, setEnergy } from "@/server/actions/energy";
import type { TaskItem } from "@/server/services/tasks";

type Offers = { split: boolean; lowEnergy: boolean };

/** "I'm stuck" on a task, wherever the task is edited. */
export function StuckButton({ task }: { task: TaskItem }) {
  const [open, setOpen] = useState(false);
  if (task.completed) return null;
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)} className="w-full">
        I’m stuck
      </Button>
      <StuckSheet task={task} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Pick why, then take what helps: a split from Claude, or lower energy. */
function StuckSheet({ task, open, onClose }: { task: TaskItem; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [offers, setOffers] = useState<Offers | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    onClose();
    setOffers(null);
  }

  async function pick(reason: StuckReason) {
    if (busy) return;
    setBusy(true);
    const result = await logStuck(task.id, reason);
    setBusy(false);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return;
    }
    if (result.data.split || result.data.lowEnergy) setOffers(result.data);
    else {
      close();
      toast("Noted. Try just 5 minutes of it.");
    }
  }

  async function take(action: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    if (busy) return;
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      toast(result.error ?? "That didn't work.", { tone: "error" });
      return;
    }
    close();
    toast(done);
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title={offers ? "This might help" : "What’s in the way?"}
      cancelLabel={offers ? "Not now" : "Cancel"}
      intro={offers ? undefined : "Pick one. The step gets smaller."}
    >
      {offers ? (
        <div className="space-y-2.5">
          {offers.split && !task.splitQueued && (
            <Button onClick={() => take(() => queueSplit(task.id), "Queued for Claude to split")} disabled={busy} className="w-full">
              Ask Claude to split
            </Button>
          )}
          {offers.split && task.splitQueued && <p className="text-small text-ink-2">A split is already queued for Claude.</p>}
          {offers.lowEnergy && (
            <Button onClick={() => take(() => setEnergy("low"), "Energy set to low: easy tasks come first")} disabled={busy} className="w-full">
              Set energy to Low
            </Button>
          )}
        </div>
      ) : (
        <div role="group" aria-label="Reason" className="grid grid-cols-2 gap-2.5">
          {STUCK_REASONS.map((reason) => (
            <Button key={reason} variant="quiet" onClick={() => pick(reason)} disabled={busy}>
              {STUCK_LABELS[reason]}
            </Button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
