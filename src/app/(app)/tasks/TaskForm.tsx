"use client";

import { useState } from "react";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { createTask, updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";

/** The Sheet's primary action submits this form. */
export const TASK_FORM_ID = "task-form";
const PRIORITIES = ["None", "Low", "Medium", "High"];
const REMINDERS = [
  { value: "", label: "None" },
  { value: "0", label: "At time" },
  { value: "15", label: "15 min before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

type Props = {
  lists: ListItem[];
  onDone: () => void;
  /** Edit an existing task. */
  task?: TaskItem;
  onDelete?: () => void;
  /** Absent for completed tasks. */
  onSnooze?: () => void;
  /** Starting values when creating a new task. */
  defaults?: { listId: number; dueDate: string | null };
};

export function TaskForm({ task, defaults, lists, onDone, onDelete, onSnooze }: Props) {
  const toast = useToast();
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [listId, setListId] = useState(String(task?.listId ?? defaults?.listId ?? ""));
  const [priority, setPriority] = useState(task?.priority ?? 0);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? defaults?.dueDate ?? "");
  const [dueTime, setDueTime] = useState(task?.dueTime ?? "");
  const [reminder, setReminder] = useState(task?.reminderOffsetMin == null ? "" : String(task.reminderOffsetMin));
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const input = {
      title,
      notes,
      listId: Number(listId),
      priority,
      dueDate: dueDate || null,
      dueTime: dueDate && dueTime ? dueTime : null,
      reminderOffsetMin: dueDate && reminder !== "" ? Number(reminder) : null,
    };
    const result = task ? await updateTask(task.id, input) : await createTask(input);
    setSaving(false);
    if (result.ok) onDone();
    else toast(result.error, { tone: "error" });
  }

  return (
    <form id={TASK_FORM_ID} onSubmit={submit} className="space-y-4">
      <Field id="task-title" label="Title" data-autofocus={!task || undefined} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <Field as="textarea" id="task-notes" label="Notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Field as="select" id="task-list" label="List" value={listId} onChange={(e) => setListId(e.target.value)}>
        {lists.map((l) => (
          <option key={l.id} value={l.id}>{l.name}</option>
        ))}
      </Field>
      <SegmentedControl
        name="task-priority"
        legend="Priority"
        options={PRIORITIES.map((label, value) => ({ value, label }))}
        value={priority}
        onChange={setPriority}
      />
      <div className="flex items-end gap-2">
        <Field id="task-due-date" label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="flex-1" />
        {dueDate && (
          <button type="button" onClick={() => setDueDate("")} className="text-body min-h-11 shrink-0 rounded-control px-3 text-accent-text">
            Clear
          </button>
        )}
      </div>
      <div className="flex gap-3">
        <Field id="task-due-time" label="Due time" type="time" disabled={!dueDate} value={dueTime} onChange={(e) => setDueTime(e.target.value)} className="flex-1" />
        <Field as="select" id="task-reminder" label="Reminder" disabled={!dueDate} value={reminder} onChange={(e) => setReminder(e.target.value)} className="flex-1">
          {REMINDERS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </Field>
      </div>
      {task && (
        <div className="space-y-2 pt-2">
          {onSnooze && (
            <Button variant="quiet" onClick={onSnooze} className="w-full">
              Move to tomorrow
            </Button>
          )}
          <Button variant="danger" onClick={onDelete} className="w-full">
            Delete task
          </Button>
        </div>
      )}
    </form>
  );
}
