"use client";

import { ArrowUpDown, Flag, Plus } from "lucide-react";
import { startTransition, useOptimistic, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError, fieldClass } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { TickMark } from "@/components/Tick";
import { useToast } from "@/components/Toast";
import { dayMonth } from "@/lib/dates";
import { addMilestone, deleteMilestone, reorderMilestones, restoreMilestone, updateMilestone } from "@/server/actions/goals";
import type { MilestoneView } from "@/server/services/goals";
import { stepMonth } from "../../parts";

const FORM_ID = "goal-step-form";

type Props = {
  goalId: number;
  today: string;
  steps: MilestoneView[];
  /** All of it that counts, the smaller goals too. */
  allDone: boolean;
  /** Egor said it was reached. */
  reached: boolean;
  onTick: (step: MilestoneView, done: boolean) => void;
  onReached: () => void;
};

/** The round tick of a step. */
export function StepTick({ step, done = step.doneOn !== null, onTick }: { step: MilestoneView; done?: boolean; onTick: (step: MilestoneView, done: boolean) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={step.name} onClick={() => onTick(step, !done)} className="-ml-2.5 -mr-1.5 grid size-11 place-items-center rounded-full">
      <TickMark done={done} />
    </button>
  );
}

/** The steps of a long goal, in his order: tick, rename, move, delete, and one field to add the next. */
export function GoalSteps({ goalId, today, steps, allDone, reached, onTick, onReached }: Props) {
  const toast = useToast();
  const field = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<MilestoneView | null>(null);
  const [reordering, setReordering] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [ordered, setOrder] = useOptimistic(steps, (state, ids: number[]) => ids.map((id) => state.find((step) => step.id === id)!));

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderMilestones(goalId, ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function add(event: React.FormEvent) {
    event.preventDefault();
    const words = name.trim();
    if (!words) return field.current?.focus();
    setName("");
    startTransition(async () => {
      const result = await addMilestone(goalId, { name: words });
      if (result.ok) return setError(undefined);
      setError(result.error);
      setName(words);
    });
  }

  return (
    <Section
      label="Steps"
      aside={steps.length > 1 && <Button variant="ghost" size="small" aria-pressed={reordering} onClick={() => setReordering(!reordering)} className="-my-3 -mr-3"><ArrowUpDown aria-hidden strokeWidth={1.8} className="size-4.5" />{reordering ? "Done" : "Reorder"}</Button>}
    >
      {allDone && !reached && (
        <div className="glass flex flex-col gap-3 rounded-panel p-5">
          <p className="font-medium">All steps done</p>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="quiet" onClick={() => field.current?.focus()}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add a step</Button>
            <Button onClick={onReached}><Flag aria-hidden strokeWidth={1.8} className="size-4.5" />It’s reached</Button>
          </div>
        </div>
      )}
      {steps.length > 0 && (
        <SortableGroup
          label="Steps"
          items={ordered}
          reordering={reordering}
          nameOf={(step) => step.name}
          onReorder={reorder}
          renderRow={(step, controls) => (
            <ListRow
              as="div"
              leading={<StepTick step={step} onTick={onTick} />}
              title={<span className={step.doneOn ? "text-ink-2" : ""}>{step.name}</span>}
              subtitle={step.doneOn ? `Done ${dayMonth(step.doneOn)}` : stepMonth(step, today)}
              onClick={reordering ? undefined : () => setEditing(step)}
              disclosure={!reordering}
              trailing={controls}
            />
          )}
        />
      )}
      <form onSubmit={add} className="flex flex-col gap-2">
        <div className="flex gap-2.5">
          <input ref={field} aria-label="Add a step" placeholder="Add a step" maxLength={120} autoComplete="off" enterKeyHint="next" value={name} onChange={(event) => setName(event.target.value)} className={`${fieldClass} min-w-0 flex-1`} />
          <Button type="submit" variant="quiet">Add</Button>
        </div>
        {error && <FieldError>{error}</FieldError>}
      </form>
      <StepSheet key={editing?.id ?? "none"} step={editing} onClose={() => setEditing(null)} />
    </Section>
  );
}

function StepSheet({ step, onClose }: { step: MilestoneView | null; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(step?.name ?? "");
  const [byMonth, setByMonth] = useState(step?.byMonth ?? "");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!step || saving) return;
    setSaving(true);
    const result = await updateMilestone(step.id, { name, byMonth: byMonth || null });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
  }

  async function remove(id: number) {
    onClose();
    const result = await deleteMilestone(id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Step deleted", {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreMilestone(id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet open={step !== null} onClose={onClose} title="Edit step" primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }} secondaryAction={step ? { label: "Delete", onClick: () => void remove(step.id), disabled: saving } : undefined}>
      {step && (
        <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
          {error && <FieldError>{error}</FieldError>}
          <Field id="step-name" label="Step" strong maxLength={120} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
          <Field id="step-month" label="By (optional)" type="month" figure value={byMonth} onChange={(event) => setByMonth(event.target.value)} />
        </form>
      )}
    </Sheet>
  );
}
