"use client";

import { BatteryLow, CircleHelp, Layers, LifeBuoy, Lightbulb, Sparkles, Zap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { STUCK_LABELS, STUCK_REASONS, type StuckReason } from "@/lib/stuck";
import { queueSplit } from "@/server/actions/capture";
import { logStuck, setEnergy } from "@/server/actions/energy";
import { useOpenKey } from "@/components/useSheetDialog";
import type { TaskItem } from "@/server/services/tasks";
import { NoteSheet } from "../brain/NoteSheet";

const ICONS: Record<StuckReason, LucideIcon> = { bored: Zap, overwhelmed: Layers, unclear: CircleHelp, tired: BatteryLow };

type Offers = { id: number; split: boolean; lowEnergy: boolean };
/** One "I'm stuck", for a lesson about it. */
type Stall = { id: number; reason: StuckReason };

/** "I'm stuck" on a task, wherever the task is edited. */
export function StuckButton({ task, size, className }: { task: TaskItem; size?: "small"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [learning, setLearning] = useState<Stall | null>(null);
  const lessonKey = useOpenKey(learning !== null);
  if (task.completed) return null;
  return (
    <>
      <Button variant="quiet" size={size} onClick={() => setOpen(true)} className={className}>
        <LifeBuoy aria-hidden strokeWidth={1.8} className="size-4.5" />
        I’m stuck
      </Button>
      <StuckSheet task={task} open={open} onClose={() => setOpen(false)} onLesson={setLearning} />
      {/* Outside the task's own form: a form can't be inside another. */}
      {lessonKey > 0 &&
        createPortal(
          <NoteSheet
            key={lessonKey}
            open={learning !== null}
            onClose={() => setLearning(null)}
            kind="lesson"
            source={learning ? { type: "stall", id: learning.id } : undefined}
            intro={learning && `Stuck on ${task.title}: ${STUCK_LABELS[learning.reason].toLowerCase()}`}
          />,
          document.body,
        )}
    </>
  );
}

/** Pick why, then take what helps: a split from Claude, or lower energy. */
function StuckSheet({ task, open, onClose, onLesson }: { task: TaskItem; open: boolean; onClose: () => void; onLesson: (stall: Stall) => void }) {
  const toast = useToast();
  const [offers, setOffers] = useState<Offers | null>(null);
  const [reason, setReason] = useState<StuckReason | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    onClose();
    setOffers(null);
    setReason(null);
  }

  async function pick(next: StuckReason) {
    if (busy || next === reason) return;
    setBusy(true);
    setReason(next);
    const result = await logStuck(task.id, next);
    setBusy(false);
    if (!result.ok) {
      setReason(null);
      toast(result.error, { tone: "error" });
      return;
    }
    if (result.data.split || result.data.lowEnergy) setOffers(result.data);
    else {
      close();
      toast("Noted. Try just 5 minutes of it.", { action: { label: "Make it a lesson", onClick: () => onLesson({ id: result.data.id, reason: next }) } });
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
    <Sheet open={open} onClose={close} title="What’s in the way?" intro={task.title}>
      <div role="group" aria-label="Reason" className="grid grid-cols-2 gap-3">
        {STUCK_REASONS.map((one) => {
          const Icon = ICONS[one];
          return (
            <button
              key={one}
              type="button"
              aria-pressed={reason === one}
              disabled={busy}
              onClick={() => pick(one)}
              className={`flex min-h-18 items-center gap-2.5 rounded-row px-3.5 text-left font-medium transition-colors duration-fast ${reason === one ? "border border-accent bg-accent-soft" : "row text-ink-2 hover:border-accent"}`}
            >
              <Icon aria-hidden strokeWidth={1.8} className="size-5 shrink-0" />
              {STUCK_LABELS[one]}
            </button>
          );
        })}
      </div>
      {offers && (
        <div className="fade-in mt-3 flex flex-col gap-3 rounded-row bg-accent-soft p-4">
          <p className="font-medium">{offers.split ? "Make it smaller" : "Do the easy ones first"}</p>
          {offers.split && !task.splitQueued && (
            <Button onClick={() => take(() => queueSplit(task.id), "Queued for Claude to split")} disabled={busy}>
              <Sparkles aria-hidden strokeWidth={1.8} className="size-4.5" />
              Ask Claude to split
            </Button>
          )}
          {offers.split && task.splitQueued && <p className="text-sm text-ink-2">A split is already queued for Claude.</p>}
          {offers.lowEnergy && (
            <Button onClick={() => take(() => setEnergy("low"), "Energy set to low: easy tasks come first")} disabled={busy}>Set energy to Low</Button>
          )}
          {reason && (
            <Button variant="ghost" size="small" className="self-start" disabled={busy} onClick={() => { close(); onLesson({ id: offers.id, reason }); }}>
              <Lightbulb aria-hidden strokeWidth={1.8} className="size-4" />
              Make it a lesson
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}
