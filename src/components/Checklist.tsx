"use client";

import { X } from "lucide-react";
import { startTransition, useOptimistic, useRef, useState } from "react";
import { updateTask } from "@/server/actions/tasks";
import type { Subtask, TaskItem, TaskPatch } from "@/server/services/tasks";
import { Button } from "./Button";
import { fieldClass } from "./Field";
import { IconButton } from "./IconButton";
import { ListRow } from "./ListGroup";
import { SortableGroup } from "./SortableGroup";
import { TaskCheckbox } from "./TaskRow";
import { useToast } from "./Toast";

/** Steps that aren't saved yet have a negative id, which the server doesn't need to see. */
export function checklistInput(steps: Subtask[]): NonNullable<TaskPatch["subtasks"]> {
  return steps.map(({ id, title, done }) => (id > 0 ? { id, title, done } : { title, done }));
}

/** A task's steps: tick, rename in place, drag by the handle, remove, and add at the end. */
export function Checklist({ steps, onChange }: { steps: Subtask[]; onChange: (steps: Subtask[]) => void }) {
  const [adding, setAdding] = useState("");
  const nextId = useRef(-1);
  const input = useRef<HTMLInputElement>(null);
  const done = steps.filter((step) => step.done).length;

  const change = (id: number, patch: Partial<Subtask>) => onChange(steps.map((step) => (step.id === id ? { ...step, ...patch } : step)));

  function add() {
    const title = adding.trim();
    if (title === "") return;
    setAdding("");
    onChange([...steps, { id: nextId.current--, title, done: false }]);
  }

  return (
    <fieldset className="min-w-0">
      <legend className="text-label mb-1.5 text-ink-3">
        Checklist
        {steps.length > 0 && <span className="mono ml-2 normal-case">{`${done}/${steps.length}`}</span>}
      </legend>
      {steps.length > 0 && (
        <div className="mb-2">
          <SortableGroup
            items={steps}
            label="Checklist"
            reordering={false}
            onReorder={(ids) => onChange(ids.map((id) => steps.find((step) => step.id === id)!))}
            nameOf={(step) => step.title}
            renderRow={(step, _controls, handle) => (
              <ListRow
                as="div"
                className="[&>div>div]:gap-1.5!"
                leading={
                  <span className="flex">
                    {handle}
                    <TaskCheckbox task={{ title: step.title, completed: step.done }} onToggle={() => change(step.id, { done: !step.done })} />
                  </span>
                }
                title={
                  <input
                    // A rename elsewhere, or one that was refused, starts the field afresh.
                    key={step.title}
                    aria-label={`Rename ${step.title}`}
                    defaultValue={step.title}
                    maxLength={200}
                    onBlur={(e) => {
                      const title = e.target.value.trim();
                      if (title === "") e.target.value = step.title;
                      else if (title !== step.title) change(step.id, { title });
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      e.currentTarget.blur();
                    }}
                    className={`text-body min-h-11 w-full min-w-0 rounded-control bg-transparent ${step.done ? "text-ink-3 line-through" : ""}`}
                  />
                }
                trailing={
                  <IconButton
                    variant="plain"
                    label={`Remove ${step.title}`}
                    onClick={() => onChange(steps.filter(({ id }) => id !== step.id))}
                    icon={<X aria-hidden strokeWidth={1.75} className="size-5" />}
                    className="-mr-2 text-ink-3!"
                  />
                }
              />
            )}
          />
        </div>
      )}
      <div className="flex gap-2">
        <input
          ref={input}
          aria-label="Add a step"
          placeholder="Add a step"
          value={adding}
          maxLength={200}
          enterKeyHint="done"
          onChange={(e) => setAdding(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
            e.preventDefault();
            add();
          }}
          className={`${fieldClass} min-w-0 flex-1`}
        />
        <Button
          variant="quiet"
          aria-label="Add step"
          disabled={adding.trim() === ""}
          // Keeps the field focused, so several steps can be typed in a row.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            add();
            input.current?.focus();
          }}
        >
          Add
        </Button>
      </div>
    </fieldset>
  );
}

/** The checklist of a saved task. Each change is saved at once, whatever else is being edited. */
export function SavedChecklist({ task }: { task: TaskItem }) {
  const toast = useToast();
  const [steps, setSteps] = useOptimistic(task.subtasks);
  return (
    <Checklist
      steps={steps}
      onChange={(next) =>
        startTransition(async () => {
          setSteps(next);
          const result = await updateTask(task.id, { subtasks: checklistInput(next) });
          if (!result.ok) toast(result.error, { tone: "error" });
        })
      }
    />
  );
}
