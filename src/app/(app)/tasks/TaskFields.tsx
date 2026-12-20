"use client";

import { useRef, type ReactNode } from "react";
import { Chip } from "@/components/Chip";
import { Field } from "@/components/Field";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Toggle } from "@/components/Toggle";
import { WeekdayPicker } from "@/components/WeekdayPicker";
import { shortDate } from "@/lib/dates";
import { addDays, startOfWeek, weekdayIndex } from "@/lib/day";
import { ENERGY_LABELS, ENERGY_LEVELS, type Energy } from "@/lib/energy";
import { MAX_INTERVAL_DAYS, firstOccurrence, followDate, isComplete, sameRule, type Recurrence } from "@/lib/recurrence";
import type { ListItem } from "@/server/services/lists";
import type { TaskInput, TaskItem, TaskPatch } from "@/server/services/tasks";

export const PRIORITIES = ["None", "Low", "Medium", "High"];
const ENERGY_OPTIONS: { value: Energy | ""; label: string }[] = [{ value: "", label: "Not set" }, ...ENERGY_LEVELS.map((value) => ({ value, label: ENERGY_LABELS[value] }))];

/** A class module an assignment can be for. */
export type ModuleOption = { key: string; label: string };
const REMINDERS = [
  { value: "", label: "None" },
  { value: "0", label: "At time of task" },
  { value: "15", label: "15 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];

const REPEATS: { value: Recurrence["type"] | ""; label: string }[] = [
  { value: "", label: "Never" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "On set days" },
  { value: "monthly", label: "Every month" },
  { value: "interval", label: "Every few days" },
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
  recurrence: Recurrence | null;
  energy: Energy | "";
  isAssignment: boolean;
  classModule: string;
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
    recurrence: task.recurrence ?? null,
    energy: task.energy ?? "",
    isAssignment: task.isAssignment ?? false,
    classModule: task.classModule ?? "",
  };
}

export function draftInput({ dueDate, dueTime, reminder, energy, isAssignment, classModule, ...rest }: TaskDraft): TaskInput {
  return {
    ...rest,
    energy: energy || null,
    isAssignment,
    classModule: isAssignment && classModule ? classModule : null,
    dueDate: dueDate || null,
    dueTime: dueDate && dueTime ? dueTime : null,
    reminderOffsetMin: dueDate && reminder !== "" ? Number(reminder) : null,
  };
}

/** Only what differs between two drafts, so saving one field never overwrites another. */
export function draftChanges(from: TaskDraft, to: TaskDraft): TaskPatch {
  const before = draftInput(from);
  const changes = Object.entries(draftInput(to)).filter(([key, value]) =>
    key === "recurrence" ? !sameRule(from.recurrence, to.recurrence) : value !== before[key as keyof TaskInput],
  );
  return Object.fromEntries(changes);
}

/** A new date carries a new task's rule along; taking the date away also stops the repeating. */
function withDate(draft: TaskDraft, dueDate: string, isNew: boolean): Partial<TaskDraft> {
  const { recurrence } = draft;
  if (!recurrence) return { dueDate };
  if (dueDate === "") return { dueDate, recurrence: null };
  return isNew ? { dueDate, recurrence: followDate(recurrence, draft.dueDate || null, dueDate) } : { dueDate };
}

type Props = {
  draft: TaskDraft;
  onChange: (change: Partial<TaskDraft>) => void;
  lists: ListItem[];
  today: string;
  /** A task that doesn't exist yet: the cursor starts in its title. */
  isNew?: boolean;
  /** In the narrow side panel the date is a plain field instead of chips. */
  panel?: boolean;
  /** A completed task keeps its rule: the next one carries it on. */
  fixedRule?: boolean;
  onTitleBlur?: () => void;
  /** Goes right under the title. */
  titleNote?: ReactNode;
  checklist: ReactNode;
  /** Class modules, for an assignment. */
  modules?: ModuleOption[];
};

export function TaskFields({ draft, onChange, lists, today, isNew = false, panel, fixedRule, onTitleBlur, titleNote, checklist, modules = [] }: Props) {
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
        data-autofocus={isNew || undefined}
        required
        maxLength={200}
        value={draft.title}
        onChange={(e) => onChange({ title: e.target.value })}
        onBlur={onTitleBlur}
        strong
      />
      {titleNote}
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
          <DueChips value={draft.dueDate} today={today} onChange={(dueDate) => onChange(withDate(draft, dueDate, isNew))} />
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
      <div className={panel ? "space-y-3.5" : "grid grid-cols-2 gap-2.5"}>
        <Field as="select" id="task-reminder" label="Reminder" disabled={!draft.dueDate} value={draft.reminder} onChange={(e) => onChange({ reminder: e.target.value })}>
          {REMINDERS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </Field>
        <RepeatFields draft={draft} today={today} disabled={fixedRule} wide={!panel} onChange={onChange} />
      </div>
      <div>
        <SegmentedControl name="task-energy" legend="Energy" options={ENERGY_OPTIONS} value={draft.energy} onChange={(energy) => onChange({ energy })} />
        {draft.energy === "" && <p className="text-small mt-1 text-ink-3">Left unset, Claude tags it.</p>}
      </div>
      <AssignmentFields draft={draft} modules={modules} onChange={onChange} />
      {checklist}
    </>
  );
}

/** A college assignment, with the class module it's for. */
function AssignmentFields({ draft, modules, onChange }: { draft: TaskDraft; modules: ModuleOption[]; onChange: Props["onChange"] }) {
  // A module that's no longer in the timetable still shows.
  const options = draft.classModule && !modules.some((m) => m.key === draft.classModule) ? [...modules, { key: draft.classModule, label: draft.classModule }] : modules;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-ink">Assignment</p>
          <p className="text-small text-ink-3">Counts down on Today from 14 days before it’s due.</p>
        </div>
        <Toggle id="task-assignment" label="Assignment" checked={draft.isAssignment} onChange={(isAssignment) => onChange({ isAssignment })} />
      </div>
      {draft.isAssignment && options.length > 0 && (
        <Field as="select" id="task-module" label="Module" value={draft.classModule} onChange={(e) => onChange({ classModule: e.target.value })} className="fade-in">
          <option value="">No module</option>
          {options.map((m) => (
            <option key={m.key} value={m.key}>{m.label}</option>
          ))}
        </Field>
      )}
    </div>
  );
}

/** The kind of repeat, and what that kind needs: its days, its day of the month or its number of days. */
function RepeatFields({ draft, today, disabled, wide, onChange }: { draft: TaskDraft; today: string; disabled?: boolean; wide: boolean; onChange: Props["onChange"] }) {
  const { recurrence, dueDate } = draft;
  const from = dueDate || today;

  function choose(rule: Recurrence | null) {
    // The due date moves to a day the rule falls on. A half-filled rule waits until it has one.
    onChange(rule && isComplete(rule) ? { recurrence: rule, dueDate: firstOccurrence(rule, from) } : { recurrence: rule });
  }

  function chooseType(type: Recurrence["type"] | "") {
    if (type === "") choose(null);
    else if (type === "daily") choose({ type });
    else if (type === "weekdays") choose({ type, weekdays: 1 << weekdayIndex(from) });
    else if (type === "monthly") choose({ type, day: Number(from.slice(8)) });
    else choose({ type, days: 2 });
  }

  const below = wide ? "col-span-2" : "";
  return (
    <>
      <Field as="select" id="task-repeat" label="Repeat" disabled={disabled} value={recurrence?.type ?? ""} onChange={(e) => chooseType(e.target.value as Recurrence["type"] | "")}>
        {REPEATS.map((r) => (
          <option key={r.value} value={r.value}>{r.label}</option>
        ))}
      </Field>
      {!disabled && recurrence?.type === "weekdays" && (
        <div className={below}>
          <WeekdayPicker value={recurrence.weekdays} onToggle={(bit) => choose({ ...recurrence, weekdays: recurrence.weekdays ^ (1 << bit) })} />
        </div>
      )}
      {!disabled && recurrence?.type === "monthly" && (
        <Field
          id="task-repeat-day"
          label="Day of the month"
          type="number"
          inputMode="numeric"
          figure
          min={1}
          max={31}
          required
          value={recurrence.day || ""}
          onChange={(e) => choose({ ...recurrence, day: Number(e.target.value) })}
          className={`fade-in ${below}`}
        />
      )}
      {!disabled && recurrence?.type === "interval" && (
        <Field
          id="task-repeat-interval"
          label="Days between"
          type="number"
          inputMode="numeric"
          figure
          min={1}
          max={MAX_INTERVAL_DAYS}
          required
          value={recurrence.days || ""}
          onChange={(e) => choose({ ...recurrence, days: Number(e.target.value) })}
          className={`fade-in ${below}`}
        />
      )}
    </>
  );
}

/** Today, Tomorrow, next Monday, or any date from the device's own picker. Tapping the chosen one clears it. */
export function DueChips({ value, today, onChange, legend = "Due" }: { value: string; today: string; onChange: (date: string) => void; legend?: string }) {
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
      <legend className="text-label text-ink-3">{legend}</legend>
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
            aria-label={`${legend} date`}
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
