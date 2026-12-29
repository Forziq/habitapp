"use client";

import { useState } from "react";
import { Chip } from "@/components/Chip";
import { Field, FieldError } from "@/components/Field";
import { Sheet } from "@/components/Sheet";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { Toggle } from "@/components/Toggle";
import { formatPercent, parsePercent, percentInput } from "@/lib/grades";
import { createAssessment, deleteAssessment, restoreAssessment, updateAssessment } from "@/server/actions/grades";
import type { AssessmentItem, GradeModule } from "@/server/services/grades";

const FORM_ID = "assessment-form";

type Props = {
  open: boolean;
  onClose: () => void;
  /** To choose from. One: it's that one. */
  modules: GradeModule[];
  /** The one to change. */
  assessment?: AssessmentItem;
};

/** Adds something that counts towards a module, or gives it its mark. */
export function AssessmentSheet({ open, onClose, modules, assessment }: Props) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  async function remove({ id, name }: AssessmentItem) {
    onClose();
    const result = await deleteAssessment(id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${name} deleted`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const back = await restoreAssessment(id);
          if (!back.ok) toast(back.error, { tone: "error" });
        },
      },
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={assessment ? "Edit assessment" : "Add a mark"}
      primaryAction={{ label: saving ? "Saving…" : "Save", form: FORM_ID, working: saving }}
      secondaryAction={assessment && { label: "Delete", onClick: () => void remove(assessment), disabled: saving }}
    >
      {open && <AssessmentForm modules={modules} assessment={assessment} saving={saving} setSaving={setSaving} onClose={onClose} />}
    </Sheet>
  );
}

function AssessmentForm({ modules, assessment, saving, setSaving, onClose }: Omit<Props, "open"> & { saving: boolean; setSaving: (saving: boolean) => void }) {
  const toast = useToast();
  const [moduleKey, setModuleKey] = useState(modules[0].key);
  const [chosen, setChosen] = useState<AssessmentItem | undefined>(assessment);
  const [name, setName] = useState(assessment?.name ?? "");
  const [weight, setWeight] = useState(assessment ? percentInput(assessment.weight) : "");
  const [mark, setMark] = useState(assessment && assessment.mark !== null ? percentInput(assessment.mark) : "");
  const [dueDate, setDueDate] = useState(assessment?.dueDate ?? "");
  const [addTask, setAddTask] = useState(false);
  const [error, setError] = useState<string>();
  const current = modules.find((module) => module.key === moduleKey)!;
  /** Added before, and still without a mark. */
  const waiting = assessment ? [] : current.assessments.filter((one) => one.mark === null);
  const canAddTask = dueDate !== "" && mark.trim() === "" && !chosen?.taskId;
  const read = mark.includes("/") ? parsePercent(mark) : null;

  function choose(one?: AssessmentItem) {
    setChosen(one);
    setName(one?.name ?? "");
    setWeight(one ? percentInput(one.weight) : "");
    setDueDate(one?.dueDate ?? "");
    setError(undefined);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const values = { name, weight, mark: mark.trim() || null, dueDate: dueDate || null, addTask: canAddTask && addTask };
    const result = chosen ? await updateAssessment(chosen.id, values) : await createAssessment({ module: moduleKey, ...values });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onClose();
    pressField();
    toast(`${name.trim()} saved`);
  }

  return (
    <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      {modules.length > 1 && (
        <Field
          as="select"
          id="assessment-module"
          label="Module"
          value={moduleKey}
          onChange={(event) => {
            setModuleKey(event.target.value);
            choose();
          }}
        >
          {modules.map((module) => <option key={module.key} value={module.key}>{module.title}</option>)}
        </Field>
      )}
      {waiting.length > 0 && (
        <div role="group" aria-label="Which one" className="flex flex-wrap gap-2">
          {waiting.map((one) => <Chip key={one.id} selected={chosen?.id === one.id} onClick={() => choose(one)}>{one.name}</Chip>)}
          <Chip selected={!chosen} onClick={() => choose()}>Something new</Chip>
        </div>
      )}
      <Field id="assessment-name" label="Name" strong maxLength={60} autoComplete="off" placeholder="Lab exam" value={name} onChange={(event) => setName(event.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Field id="assessment-weight" label="Worth, % of the module" figure inputMode="decimal" maxLength={8} autoComplete="off" placeholder="40" value={weight} onChange={(event) => setWeight(event.target.value)} />
        <Field id="assessment-mark" label="Mark, if you have it" figure maxLength={12} autoComplete="off" placeholder="68 or 34/50" value={mark} onChange={(event) => setMark(event.target.value)} />
      </div>
      {read !== null && <p className="text-small -mt-2 text-ink-2" aria-live="polite">That’s <span className="mono">{formatPercent(read)}</span></p>}
      <Field id="assessment-due" label="Date (optional)" type="date" figure value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
      {canAddTask && (
        <div className="flex items-center justify-between gap-3">
          <p className="font-medium">Add it to Tasks too</p>
          <Toggle id="assessment-task" label="Add it to Tasks too" checked={addTask} onChange={setAddTask} />
        </div>
      )}
    </form>
  );
}
