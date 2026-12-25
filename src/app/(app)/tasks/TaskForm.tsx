"use client";

import { CalendarArrowDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Checklist, SavedChecklist, checklistInput } from "@/components/Checklist";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { UnderstoodChips, readQuickAdd, useUnderstood } from "@/components/QuickAdd";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { recurrenceLabel } from "@/lib/recurrence";
import { createTask, updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { EditScope, Subtask, TaskItem, TaskPatch } from "@/server/services/tasks";
import { AskClaudeSplit } from "./AskClaudeSplit";
import { StuckButton } from "./StuckButton";
import { PickedShots } from "../track/trading/NewShots";
import { sendTaskImages, TaskImages } from "./TaskImages";
import { TaskFields, draftChanges, draftInput, taskDraft, type ModuleOption, type TaskDraft } from "./TaskFields";

/** The Sheet's primary action submits this form. */
const TASK_FORM_ID = "task-form";
const formClass = "flex flex-col gap-4";

const tidy = (text: string) => text.trim().replace(/\s+/g, " ");

type NewProps = {
  lists: ListItem[];
  today: string;
  onDone: () => void;
  defaults?: { listId: number; dueDate: string | null };
  modules?: ModuleOption[];
};

/** Dates and the rest typed in the title move to their own fields when the title is left. */
function NewTaskForm({ lists, today, onDone, defaults, modules }: NewProps) {
  const toast = useToast();
  const router = useRouter();
  const [draft, setDraft] = useState(() => taskDraft({ listId: lists[0].id, ...defaults }));
  const [steps, setSteps] = useState<Subtask[]>([]);
  const [pictures, setPictures] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  /** What was moved out of the title, the title that was left, and the draft from before. */
  const [moved, setMoved] = useState<{ words: string; title: string; from: TaskDraft } | null>(null);
  /** The title has to stay as it was typed. */
  const [keepTitle, setKeepTitle] = useState(false);
  // What is left after a move has been read already, until it's edited.
  const settled = moved !== null && moved.title === draft.title;
  const literal = keepTitle || settled;
  const typed = useUnderstood(literal ? "" : draft.title, { today, lists, defaultDate: draft.dueDate || null });
  const reading = typed !== null && typed.title !== "" && typed.title !== tidy(draft.title);

  /** What the title says about the other fields, if anything. */
  async function readTitle(): Promise<{ fields: Partial<TaskDraft> & { title: string }; words: string } | null> {
    if (literal) return null;
    const found = await readQuickAdd(draft.title, { today, lists, defaultDate: draft.dueDate || null });
    if (found.title === "" || found.title === tidy(draft.title)) return null;
    return {
      words: found.understood,
      fields: {
        title: found.title,
        dueDate: found.dueDate ?? "",
        dueTime: found.dueTime ?? draft.dueTime,
        priority: found.priority || draft.priority,
        listId: found.listId ?? draft.listId,
        reminder: found.reminderOffsetMin === null ? draft.reminder : String(found.reminderOffsetMin),
        recurrence: found.recurrence ?? draft.recurrence,
      },
    };
  }

  async function applyTitle() {
    const read = await readTitle();
    if (!read) return;
    setDraft((latest) => (latest.title === draft.title ? { ...latest, ...read.fields } : latest));
    setMoved({ words: read.words, title: read.fields.title, from: draft });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = await createTask({ ...draftInput({ ...draft, ...(await readTitle())?.fields }), subtasks: checklistInput(steps) });
    if (!result.ok) {
      setSaving(false);
      return void toast(result.error, { tone: "error" });
    }
    // The task is there whatever happens to its pictures, so the form doesn't add it a second time.
    const problem = await sendTaskImages(result.data.id, pictures);
    setSaving(false);
    if (problem) toast(`Task added, but not every picture: ${problem}`, { tone: "error" });
    if (pictures.length > 0) router.refresh();
    onDone();
  }

  const note = reading ? (
    <div aria-live="polite" className="fade-in flex flex-wrap items-center gap-1.5">
      <UnderstoodChips understood={typed} today={today} lists={lists} />
    </div>
  ) : settled && moved.words ? (
    <div aria-live="polite" className="-mt-1 flex items-center justify-between gap-3">
      <p className="text-small text-ink-2">Understood from “{moved.words}”</p>
      <button
        type="button"
        onClick={() => {
          setKeepTitle(true);
          setDraft(moved.from);
          setMoved(null);
        }}
        className="-my-2 min-h-11 shrink-0 rounded-field px-1 text-sm font-semibold text-accent"
      >
        Keep as typed
      </button>
    </div>
  ) : null;

  return (
    <form id={TASK_FORM_ID} onSubmit={submit} className={formClass}>
      <TaskFields
        isNew
        draft={draft}
        onChange={(change) => setDraft((d) => ({ ...d, ...change }))}
        lists={lists}
        today={today}
        onTitleBlur={applyTitle}
        titleNote={note}
        modules={modules}
        checklist={<Checklist steps={steps} onChange={setSteps} />}
        pictures={<PickedShots noun="picture" files={pictures} onChange={setPictures} />}
      />
    </form>
  );
}

type EditProps = {
  task: TaskItem;
  lists: ListItem[];
  today: string;
  onDone: () => void;
  onDelete?: () => void;
  /** Absent for completed tasks. */
  onSnooze?: () => void;
  modules?: ModuleOption[];
};

function EditTaskForm({ task, lists, today, onDone, onDelete, onSnooze, modules }: EditProps) {
  const toast = useToast();
  const [original] = useState(() => taskDraft(task));
  const [draft, setDraft] = useState(original);
  const [saving, setSaving] = useState(false);
  /** Changes to a repeating task, waiting for an answer about the ones after it. */
  const [asking, setAsking] = useState<TaskPatch | null>(null);

  async function save(changes: TaskPatch, scope?: EditScope) {
    setAsking(null);
    setSaving(true);
    const result = await updateTask(task.id, changes, scope);
    setSaving(false);
    if (result.ok) onDone();
    else toast(result.error, { tone: "error" });
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const changes = draftChanges(original, draft);
    if (Object.keys(changes).length === 0) onDone();
    // A new rule is about the ones after it, so there is nothing to ask.
    else if (task.recurrence && !task.completed && changes.recurrence === undefined) setAsking(changes);
    else void save(changes);
  }

  return (
    <form id={TASK_FORM_ID} onSubmit={submit} className={formClass}>
      <TaskFields
        draft={draft}
        onChange={(change) => setDraft((d) => ({ ...d, ...change }))}
        lists={lists}
        today={today}
        fixedRule={task.completed}
        checklist={
          <>
            <SavedChecklist task={task} />
            <AskClaudeSplit task={task} />
          </>
        }
        pictures={<TaskImages task={task} />}
        book={task.book}
        modules={modules}
      />
      <div className="flex gap-3">
        <StuckButton task={task} className="flex-1 px-3!" />
        {onSnooze && (
          <Button variant="quiet" aria-label="Move to tomorrow" onClick={onSnooze} className="flex-1 px-3!">
            <CalendarArrowDown aria-hidden strokeWidth={1.8} className="size-4.5" />
            Tomorrow
          </Button>
        )}
      </div>
      <Button variant="ghost" onClick={onDelete} className="self-center text-danger!">Delete task</Button>
      <ConfirmSheet
        open={asking !== null}
        tone="choice"
        title="Change which ones?"
        message={task.recurrence ? `${task.title} · ${recurrenceLabel(task.recurrence)}` : ""}
        confirmLabel="Just this one"
        onConfirm={() => asking && save(asking, "this")}
        alternative={{ label: "This and future", onClick: () => asking && void save(asking, "future") }}
        onCancel={() => setAsking(null)}
      />
    </form>
  );
}

export function NewTaskSheet({ open, onClose, ...form }: { open: boolean; onClose: () => void } & Omit<NewProps, "onDone">) {
  return (
    <Sheet open={open} onClose={onClose} title="New task" detent="large" primaryAction={{ label: "Add task", form: TASK_FORM_ID }}>
      <NewTaskForm {...form} onDone={onClose} />
    </Sheet>
  );
}

/** Editing on phones, and from screens without the side panel. */
export function EditTaskSheet({ task, onClose, ...form }: { task: TaskItem | null; onClose: () => void } & Omit<EditProps, "task" | "onDone">) {
  return (
    <Sheet open={task !== null} onClose={onClose} title="Edit task" detent="large" primaryAction={{ label: "Save", form: TASK_FORM_ID }}>
      {task && <EditTaskForm key={task.id} {...form} task={task} onDone={onClose} />}
    </Sheet>
  );
}
