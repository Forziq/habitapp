"use client";

import { useRef, useState, type ReactNode } from "react";
import { Chip, chipClass } from "@/components/Chip";
import { Field } from "@/components/Field";
import { BookField } from "@/components/Reading";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Toggle } from "@/components/Toggle";
import { WeekdayPicker } from "@/components/WeekdayPicker";
import { shortDate } from "@/lib/dates";
import { addDays, startOfWeek, weekdayIndex } from "@/lib/day";
import type { BookRef } from "@/lib/media";
import { MAX_INTERVAL_DAYS, firstOccurrence, followDate, isComplete, sameRule, type Recurrence } from "@/lib/recurrence";
import { REMINDER_MAX, REMINDER_UNITS, reminderUnit, type ReminderUnit } from "@/lib/task-reminders";
import type { ListItem } from "@/server/services/lists";
import type { TaskInput, TaskItem, TaskPatch } from "@/server/services/tasks";

const PRIORITIES = ["None", "Low", "Medium", "High"];
/** The marks a task row shows, with their names for screen readers. */
export const PRIORITY_OPTIONS = PRIORITIES.map((name, value) => ({
  value,
  label: value === 0 ? name : <><span aria-hidden className="mono">{"!".repeat(value)}</span><span className="sr-only">{name}</span></>,
}));

/** A class module an assignment can be for. */
export type ModuleOption = { key: string; label: string };
const REMINDERS = [
  { value: "", label: "None" },
  { value: "0", label: "At time of task" },
  { value: "15", label: "15 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "1440", label: "1 day before" },
];
const CUSTOM = "custom";
/** What a time of his own starts from. */
const FIRST_CUSTOM = "30";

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
  isAssignment: boolean;
  classModule: string;
  bookId: number | null;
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
    isAssignment: task.isAssignment ?? false,
    classModule: task.classModule ?? "",
    bookId: task.book?.id ?? null,
  };
}

export function draftInput({ dueDate, dueTime, reminder, isAssignment, classModule, ...rest }: TaskDraft): TaskInput {
  return {
    ...rest,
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
  /** A completed task keeps its rule: the next one carries it on. */
  fixedRule?: boolean;
  onTitleBlur?: () => void;
  /** Goes right under the title. */
  titleNote?: ReactNode;
  checklist: ReactNode;
  /** Go with the notes, right under them. */
  pictures: ReactNode;
  /** Class modules, for an assignment. */
  modules?: ModuleOption[];
  /** The book it is about now. */
  book?: BookRef | null;
};

export function TaskFields({ draft, onChange, lists, today, isNew = false, fixedRule, onTitleBlur, titleNote, checklist, pictures, modules = [], book = null }: Props) {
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
      {checklist}
      <DueChips optional value={draft.dueDate} today={today} onChange={(dueDate) => onChange(withDate(draft, dueDate, isNew))} />
      <div className="grid grid-cols-2 gap-3">
        <Field id="task-due-time" label="Time" type="time" figure disabled={!draft.dueDate} value={draft.dueTime} onChange={(e) => onChange({ dueTime: e.target.value })} />
        <Field as="select" id="task-list" label="List" value={draft.listId} onChange={(e) => onChange({ listId: Number(e.target.value) })}>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </Field>
      </div>
      <SegmentedControl name="task-priority" legend="Priority" options={PRIORITY_OPTIONS} value={draft.priority} onChange={(priority) => onChange({ priority })} />
      <div className="grid grid-cols-2 gap-3">
        <RepeatFields draft={draft} today={today} disabled={fixedRule} onChange={onChange}>
          <ReminderFields value={draft.reminder} disabled={!draft.dueDate} onChange={(reminder) => onChange({ reminder })} />
        </RepeatFields>
      </div>
      <AssignmentFields draft={draft} modules={modules} onChange={onChange} />
      <BookField id="task-book" value={draft.bookId} linked={book} note="Completing it asks what you read." onChange={(bookId) => onChange({ bookId })} />
      <Field as="textarea" id="task-notes" label="Notes" rows={2} maxLength={2000} placeholder="Optional" value={draft.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      {pictures}
    </>
  );
}

/** A college assignment, with the class module it's for. */
function AssignmentFields({ draft, modules, onChange }: { draft: TaskDraft; modules: ModuleOption[]; onChange: Props["onChange"] }) {
  // A module that's no longer in the timetable still shows.
  const options = draft.classModule && !modules.some((m) => m.key === draft.classModule) ? [...modules, { key: draft.classModule, label: draft.classModule }] : modules;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-medium">Assignment</p>
          <p className="text-small text-ink-2">Counts down on Today, 14 days ahead</p>
        </div>
        <Toggle id="task-assignment" label="Assignment" checked={draft.isAssignment} onChange={(isAssignment) => onChange({ isAssignment })} />
      </div>
      {draft.isAssignment && options.length > 0 && (
        <Field as="select" id="task-module" label="Module" value={draft.classModule} onChange={(e) => onChange({ classModule: e.target.value })}>
          <option value="">No module</option>
          {options.map((m) => (
            <option key={m.key} value={m.key}>{m.label}</option>
          ))}
        </Field>
      )}
    </div>
  );
}

/** The kind of repeat, the field beside it, and what that kind needs: its days, its day of the month or its number of days. */
function RepeatFields({ draft, today, disabled, onChange, children }: { draft: TaskDraft; today: string; disabled?: boolean; onChange: Props["onChange"]; children: ReactNode }) {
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

  return (
    <>
      <Field as="select" id="task-repeat" label="Repeat" disabled={disabled} value={recurrence?.type ?? ""} onChange={(e) => chooseType(e.target.value as Recurrence["type"] | "")}>
        {REPEATS.map((r) => (
          <option key={r.value} value={r.value}>{r.label}</option>
        ))}
      </Field>
      {children}
      {!disabled && recurrence?.type === "weekdays" && (
        <div className="col-span-2">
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
          className="col-span-2"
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
          className="col-span-2"
        />
      )}
    </>
  );
}

/** The usual times, or any number of minutes, hours or days. */
function ReminderFields({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (minutes: string) => void }) {
  const [ownUnit, setOwnUnit] = useState<ReminderUnit | null>(null);
  const custom = ownUnit !== null || !REMINDERS.some((one) => one.value === value);
  const unit = ownUnit ?? reminderUnit(Number(value));
  const most = REMINDER_MAX / REMINDER_UNITS[unit];
  const amount = value === "" ? "" : Number(value) / REMINDER_UNITS[unit];

  const save = (count: number, by: ReminderUnit) => onChange(String(Math.min(Math.round(count), REMINDER_MAX / REMINDER_UNITS[by]) * REMINDER_UNITS[by]));

  function choose(next: string) {
    if (next !== CUSTOM) {
      setOwnUnit(null);
      return onChange(next);
    }
    const from = value === "" || value === "0" ? FIRST_CUSTOM : value;
    setOwnUnit(reminderUnit(Number(from)));
    if (from !== value) onChange(from);
  }

  return (
    <>
      <Field as="select" id="task-reminder" label="Reminder" disabled={disabled} value={custom ? CUSTOM : value} onChange={(e) => choose(e.target.value)}>
        {REMINDERS.map((r) => (
          <option key={r.value} value={r.value}>{r.label}</option>
        ))}
        <option value={CUSTOM}>Custom</option>
      </Field>
      {!disabled && custom && (
        <div className="col-span-2 grid grid-cols-2 gap-3">
          <Field id="task-reminder-amount" label="Remind me" type="number" inputMode="numeric" figure min={1} max={most} required value={amount} onChange={(e) => {
            setOwnUnit(unit);
            if (e.target.value === "") onChange("");
            else save(Math.max(0, Number(e.target.value)), unit);
          }} />
          <Field as="select" id="task-reminder-unit" label="Before it’s due" value={unit} onChange={(e) => {
            const next = e.target.value as ReminderUnit;
            setOwnUnit(next);
            if (amount !== "") save(amount, next);
          }}>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
          </Field>
        </div>
      )}
    </>
  );
}

type DueProps = {
  value: string;
  today: string;
  onChange: (date: string) => void;
  legend?: string;
  /** Offers "No date" too. */
  optional?: boolean;
  /** The first and last day that can be picked. */
  from?: string;
  to?: string;
};

/** No date, today, tomorrow, next Monday, or any date from the device's own picker. */
export function DueChips({ value, today, onChange, legend = "Due", optional, from, to }: DueProps) {
  const input = useRef<HTMLInputElement>(null);
  const monday = addDays(startOfWeek(today), 7);
  const quick = [
    ...(optional ? [{ label: "No date", date: "" }] : []),
    { label: "Today", date: today },
    { label: "Tomorrow", date: addDays(today, 1) },
    { label: `Mon ${Number(monday.slice(8))}`, date: monday },
  ].filter(({ date }) => date === "" || !from || date >= from);
  // On a Sunday next Monday is tomorrow; only one chip should light up.
  const chosen = quick.find(({ date }) => date === value);
  const other = value !== "" && !chosen;

  return (
    <fieldset>
      <legend className="text-field-label mb-1.5">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {quick.map(({ label, date }) => (
          <Chip key={label} selected={chosen?.label === label} onClick={() => onChange(date)}>{label}</Chip>
        ))}
        <span className="group relative">
          <span aria-hidden className={`${chipClass(other)} group-focus-within:outline-2 group-focus-within:outline-offset-2 group-focus-within:outline-accent`}>
            {other ? shortDate(value) : "Pick…"}
          </span>
          {/* The real field lies over the chip, so a tap opens the device's date picker. */}
          <input
            ref={input}
            id="task-due-date"
            type="date"
            min={from}
            max={to}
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
