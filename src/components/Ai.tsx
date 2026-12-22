"use client";

import { Zap } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { JobRef } from "@/lib/ai";
import { runWithOpenRouter, saveSteps } from "@/server/actions/ai";
import { restoreInboxItem } from "@/server/actions/capture";
import { Button } from "./Button";
import { fieldClass } from "./Field";
import { pressField } from "./shell/press";
import { Sheet } from "./Sheet";
import { PickMark } from "./Tick";
import { useToast } from "./Toast";
import { useOpenKey } from "./useSheetDialog";

type Ai = {
  /** OpenRouter is on and under its cap. Its buttons only show then. */
  ready: boolean;
  /** The job that is running, or null. */
  running: string | null;
  run: (job: JobRef) => void;
};

const AiContext = createContext<Ai>({ ready: false, running: null, run: () => {} });
export const useAi = () => useContext(AiContext);

const keyOf = ({ type, targetId }: JobRef) => `${type} ${targetId}`;

type Proposal = { taskId: number; title: string; steps: string[] };

/** Runs queued jobs with OpenRouter, one at a time, and shows a split before it's saved. */
export function AiProvider({ ready, children }: { ready: boolean; children: ReactNode }) {
  const toast = useToast();
  const [running, setRunning] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const sheetKey = useOpenKey(proposal !== null);

  async function run(job: JobRef) {
    if (running) return;
    setRunning(keyOf(job));
    const result = await runWithOpenRouter(job).catch(() => ({ ok: false as const, error: "That didn’t work. Try again." }));
    setRunning(null);
    if (!result.ok) return toast(result.error, { tone: "error" });
    if (result.data.kind === "steps") return setProposal({ taskId: job.targetId, title: result.data.title, steps: result.data.steps });
    const { message, deletedItem } = result.data;
    pressField();
    toast(
      message,
      deletedItem === null
        ? undefined
        : {
            action: {
              label: "Undo",
              onClick: async () => {
                const undone = await restoreInboxItem(deletedItem);
                if (!undone.ok) toast(undone.error, { tone: "error" });
              },
            },
          },
    );
  }

  return (
    <AiContext.Provider value={{ ready, running, run }}>
      {children}
      <StepsSheet key={sheetKey} proposal={proposal} onClose={() => setProposal(null)} />
    </AiContext.Provider>
  );
}

/** "Run with OpenRouter now", on anything that is queued for Claude. Nothing unless it's switched on. */
export function RunButton({ job, name, className }: {
  job: JobRef;
  /** In a list: what it runs, and a shorter label. */
  name?: string;
  className?: string;
}) {
  const { ready, running, run } = useAi();
  if (!ready) return null;
  const mine = running === keyOf(job);
  const label = name ? "Run now" : "Run with OpenRouter now";
  return (
    <Button
      variant="quiet"
      size="small"
      working={mine}
      disabled={running !== null}
      aria-label={name ? `${mine ? "Running…" : label} with OpenRouter: ${name}` : undefined}
      onClick={() => run(job)}
      className={className}
    >
      <Zap aria-hidden strokeWidth={1.8} className="size-4.5" />
      {mine ? "Running…" : label}
    </Button>
  );
}

/** The steps OpenRouter suggests: reword, untick, then add. */
function StepsSheet({ proposal, onClose }: { proposal: Proposal | null; onClose: () => void }) {
  const toast = useToast();
  const [steps, setSteps] = useState(() => proposal?.steps.map((title) => ({ title, keep: true })) ?? []);
  const [saving, setSaving] = useState(false);
  const kept = steps.filter((step) => step.keep && step.title.trim() !== "");

  const change = (at: number, patch: Partial<(typeof steps)[number]>) => setSteps(steps.map((step, index) => (index === at ? { ...step, ...patch } : step)));

  async function save() {
    if (!proposal) return;
    setSaving(true);
    const result = await saveSteps(proposal.taskId, kept.map((step) => step.title));
    setSaving(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
    pressField();
    toast(kept.length === 1 ? "Added 1 step" : `Added ${kept.length} steps`);
  }

  return (
    <Sheet
      open={proposal !== null}
      onClose={onClose}
      title="Suggested steps"
      intro={proposal?.title}
      primaryAction={{ label: saving ? "Saving…" : kept.length === 1 ? "Add 1 step" : `Add ${kept.length} steps`, onClick: save, working: saving, disabled: kept.length === 0 }}
    >
      <ul aria-label="Suggested steps" className="flex flex-col gap-2">
        {steps.map((step, index) => (
          <li key={index} className="flex items-center gap-1">
            <label className="-ml-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-field has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
              <input type="checkbox" aria-label={`Keep step ${index + 1}`} checked={step.keep} onChange={() => change(index, { keep: !step.keep })} className="sr-only" />
              <PickMark picked={step.keep} />
            </label>
            <input
              aria-label={`Step ${index + 1}`}
              value={step.title}
              maxLength={200}
              disabled={!step.keep}
              onChange={(e) => change(index, { title: e.target.value })}
              className={fieldClass}
            />
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
