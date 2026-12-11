"use client";

import { useState } from "react";
import { useToast } from "@/components/Toast";
import { createTask, updateTask } from "@/server/actions/tasks";
import type { ListItem, TaskItem } from "@/server/queries";

const field = "min-h-12 w-full rounded-xl border border-separator bg-background px-4 disabled:opacity-50";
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
  /** Starting values when creating a new task. */
  defaults?: { listId: number; dueDate: string | null };
};

export function TaskForm({ task, defaults, lists, onDone, onDelete }: Props) {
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
    else toast(result.error);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="task-title" className="mb-1 block text-sm text-muted">Title</label>
        <input id="task-title" required autoFocus={!task} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
      </div>
      <div>
        <label htmlFor="task-notes" className="mb-1 block text-sm text-muted">Notes</label>
        <textarea id="task-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${field} py-3`} />
      </div>
      <div>
        <label htmlFor="task-list" className="mb-1 block text-sm text-muted">List</label>
        <select id="task-list" value={listId} onChange={(e) => setListId(e.target.value)} className={field}>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm text-muted">Priority</legend>
        <div className="flex gap-2">
          {PRIORITIES.map((label, value) => (
            <label
              key={label}
              className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${
                priority === value ? "border-accent bg-accent font-semibold text-white" : "border-separator bg-background"
              }`}
            >
              <input type="radio" name="task-priority" checked={priority === value} onChange={() => setPriority(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="task-due-date" className="mb-1 block text-sm text-muted">Due date</label>
        <div className="flex gap-2">
          <input id="task-due-date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={field} />
          {dueDate && (
            <button type="button" onClick={() => setDueDate("")} className="min-h-12 shrink-0 rounded-xl px-3 text-accent">
              Clear
            </button>
          )}
        </div>
      </div>
      <div className="flex gap-3">
        <div className="flex-1">
          <label htmlFor="task-due-time" className="mb-1 block text-sm text-muted">Due time</label>
          <input id="task-due-time" type="time" disabled={!dueDate} value={dueTime} onChange={(e) => setDueTime(e.target.value)} className={field} />
        </div>
        <div className="flex-1">
          <label htmlFor="task-reminder" className="mb-1 block text-sm text-muted">Reminder</label>
          <select id="task-reminder" disabled={!dueDate} value={reminder} onChange={(e) => setReminder(e.target.value)} className={field}>
            {REMINDERS.map((r) => (
              <option key={r.value} value={r.value}>{r.label}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex gap-3 pt-2">
        {task && (
          <button type="button" onClick={onDelete} className="min-h-12 flex-1 rounded-xl bg-background font-medium text-danger">
            Delete
          </button>
        )}
        <button type="submit" disabled={saving} className="min-h-12 flex-1 rounded-xl bg-accent font-semibold text-white disabled:opacity-50">
          {task ? "Save" : "Add task"}
        </button>
      </div>
    </form>
  );
}
