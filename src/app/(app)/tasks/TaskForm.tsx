"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { createTask, updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import { TaskFields, draftInput, taskDraft } from "./TaskFields";

/** The Sheet's primary action submits this form. */
const TASK_FORM_ID = "task-form";

type FormProps = {
  lists: ListItem[];
  today: string;
  onDone: () => void;
  /** Edit an existing task. */
  task?: TaskItem;
  onDelete?: () => void;
  /** Absent for completed tasks. */
  onSnooze?: () => void;
  /** Starting values when creating a new task. */
  defaults?: { listId: number; dueDate: string | null };
};

function TaskForm({ task, defaults, lists, today, onDone, onDelete, onSnooze }: FormProps) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => taskDraft(task ?? { listId: lists[0].id, ...defaults }));
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = task ? await updateTask(task.id, draftInput(draft)) : await createTask(draftInput(draft));
    setSaving(false);
    if (result.ok) onDone();
    else toast(result.error, { tone: "error" });
  }

  return (
    <form id={TASK_FORM_ID} onSubmit={submit} className="space-y-3.5 desk:space-y-4">
      <TaskFields draft={draft} onChange={(change) => setDraft((d) => ({ ...d, ...change }))} lists={lists} today={today} autoFocus={!task} />
      {task && (
        <div className="flex gap-2 pt-1">
          <Button variant="danger" onClick={onDelete} className="flex-1">
            Delete task
          </Button>
          {onSnooze && (
            <Button variant="quiet" onClick={onSnooze} className="flex-1">
              Move to tomorrow
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

export function NewTaskSheet({ open, onClose, ...form }: { open: boolean; onClose: () => void } & Pick<FormProps, "lists" | "today" | "defaults">) {
  return (
    <Sheet open={open} onClose={onClose} title="New task" detent="large" primaryAction={{ label: "Add", desktopLabel: "Add task", form: TASK_FORM_ID }}>
      <TaskForm {...form} onDone={onClose} />
    </Sheet>
  );
}

/** Editing on phones, and from screens without the side panel. */
export function EditTaskSheet({ task, onClose, ...form }: { task: TaskItem | null; onClose: () => void } & Pick<FormProps, "lists" | "today" | "onDelete" | "onSnooze">) {
  return (
    <Sheet open={task !== null} onClose={onClose} title="Edit task" detent="large" primaryAction={{ label: "Save", form: TASK_FORM_ID }}>
      {task && <TaskForm key={task.id} {...form} task={task} onDone={onClose} />}
    </Sheet>
  );
}
