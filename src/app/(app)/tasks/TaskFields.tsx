"use client";

import { useRef } from "react";
import { Chip } from "@/components/Chip";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { shortDate } from "@/lib/dates";
import { addDays, startOfWeek } from "@/lib/day";
import type { ListItem } from "@/server/services/lists";
import type { TaskInput, TaskItem } from "@/server/services/tasks";

const PRIORITIES = ["None", "Low", "Medium", "High"];
const REMINDERS = [
  { value: "", label: "None" },
  { value: "0", label: "At time of task" },
  { value: "15", label: "15 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

/** What the form holds: empty strings stand for "not set". */
export type TaskDraft = {
  title: string;
  notes: string;
  listId: number;
  priority: number;
  dueDate: string;
  dueTime: string;
  reminder: string;
};

export function taskDraft(task: Partial<TaskItem> & { listId: number }): TaskDraft {
  return {
    title: task.title ?? "",
    notes: task.notes ?? "",
    listId: task.listId,
    priority: task.priority ?? 0,
    dueDate: task.dueDate ?? "",
    dueTime: task.dueTime ?? "",
    reminder: task.reminderOffsetMin == null ? "" : String(task.reminderOffsetMin),
  };
}

export function draftInput({ dueDate, dueTime, reminder, ...rest }: TaskDraft): TaskInput {
  return {
    ...rest,
    dueDate: dueDate || null,
    dueTime: dueDate && dueTime ? dueTime : null,
    reminderOffsetMin: dueDate && reminder !== "" ? Number(reminder) : null,
  };
}

type Props = {
  draft: TaskDraft;
  onChange: (change: Partial<TaskDraft>) => void;
  lists: ListItem[];
  today: string;
  autoFocus?: boolean;
  /** In the narrow side panel the date is a plain field instead of chips. */
  panel?: boolean;
};

export function TaskFields({ draft, onChange, lists, today, autoFocus, panel }: Props) {
  const list = (
    <Field as="select" id="task-list" label="List" value={draft.listId} onChange={(e) => onChange({ listId: Number(e.target.value) })}>
      {lists.map((l) => (
        <option key={l.id} value={l.id}>{l.name}</option>
      ))}
    </Field>
  );
  const time = (
    <Field id="task-due-time" label="Time" type="time" figure disabled={!draft.dueDate} value={draft.dueTime} onChange={(e) => onChange({ dueTime: e.target.value })} />
  );

  return (
    <>
      <Field
        id="task-title"
        label="Title"
        data-autofocus={autoFocus || undefined}
        required
        maxLength={200}
        value={draft.title}
        onChange={(e) => onChange({ title: e.target.value })}
        strong
      />
      <Field as="textarea" id="task-notes" label="Notes" rows={panel ? 3 : 2} maxLength={2000} value={draft.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      {panel ? (
        <>
          <div className="grid grid-cols-[1.35fr_1fr] gap-2.5 [&_input]:px-2.5 [&_input]:text-[0.8125rem]">
            <Field id="task-due-date" label="Due" type="date" figure value={draft.dueDate} onChange={(e) => onChange({ dueDate: e.target.value })} />
            {time}
          </div>
          {list}
        </>
      ) : (
        <>
          <DueChips value={draft.dueDate} today={today} onChange={(dueDate) => onChange({ dueDate })} />
          <div className="grid grid-cols-2 gap-2.5">
            {time}
            {list}
          </div>
        </>
      )}
      <SegmentedControl
        name="task-priority"
        legend="Priority"
        options={PRIORITIES.map((label, value) => ({ value, label }))}
        value={draft.priority}
        onChange={(priority) => onChange({ priority })}
      />
      <Field as="select" id="task-reminder" label="Reminder" disabled={!draft.dueDate} value={draft.reminder} onChange={(e) => onChange({ reminder: e.target.value })}>
        {REMINDERS.map((r) => (
          <option key={r.value} value={r.value}>{r.label}</option>
        ))}
      </Field>
    </>
  );
}

/** Today, Tomorrow, next Monday, or any date from the device's own picker. Tapping the chosen one clears it. */
function DueChips({ value, today, onChange }: { value: string; today: string; onChange: (date: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const quick = [
    { label: "Today", date: today },
    { label: "Tomorrow", date: addDays(today, 1) },
    { label: "Next week", date: addDays(startOfWeek(today), 7) },
  ];
  // On a Sunday next Monday is tomorrow; only one chip should light up.
  const chosen = quick.find(({ date }) => date === value);
  const other = value !== "" && !chosen;

  return (
    <fieldset>
      <legend className="text-label text-ink-3">Due</legend>
      <div className="mt-0.5 flex flex-wrap gap-x-2">
        {quick.map(({ label, date }) => (
          <Chip key={label} kind="choice" selected={chosen?.label === label} onClick={() => onChange(chosen?.label === label ? "" : date)}>
            {label}
          </Chip>
        ))}
        <span className="group relative flex h-11 items-center">
          <span
            aria-hidden
            className={`flex h-9 items-center rounded-control border px-3 text-sm font-semibold transition-colors duration-fast group-focus-within:outline-2 group-focus-within:outline-offset-2 group-focus-within:outline-accent ${
              other ? "border-accent-ring bg-accent-soft text-accent-text" : "border-line bg-surface text-ink-2 group-hover:bg-raised"
            }`}
          >
            {other ? shortDate(value) : "Pick…"}
          </span>
          {/* The real field lies over the chip, so a tap opens the device's date picker. */}
          <input
            ref={input}
            id="task-due-date"
            type="date"
            aria-label="Due date"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onClick={() => {
              try {
                input.current?.showPicker();
              } catch {
                // Already open, or the browser opens it by itself.
              }
            }}
            className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0"
          />
        </span>
      </div>
    </fieldset>
  );
}
