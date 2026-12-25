"use client";

import { Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { SavedChecklist } from "@/components/Checklist";
import { IconButton } from "@/components/IconButton";
import { useToast } from "@/components/Toast";
import { updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { EditScope, TaskItem } from "@/server/services/tasks";
import { AskClaudeSplit } from "./AskClaudeSplit";
import { StuckButton } from "./StuckButton";
import { TaskImages } from "./TaskImages";
import { TaskFields, draftChanges, taskDraft, type ModuleOption, type TaskDraft } from "./TaskFields";

const SAVE_DELAY_MS = 500;
const SAVED_STAYS_MS = 1500;

type Props = {
  task: TaskItem;
  lists: ListItem[];
  today: string;
  onClose: () => void;
  onDelete: () => void;
  onSnooze: () => void;
  onToggle: () => void;
  modules?: ModuleOption[];
};

/** Desktop: the open task on the right. Changes save by themselves, also when it closes. */
export function TaskPanel({ task, lists, today, onClose, onDelete, onSnooze, onToggle, modules }: Props) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => taskDraft(task));
  const [saved, setSaved] = useState(false);
  const unsaved = useRef<TaskDraft | null>(null);
  /** The draft as the server has it, so each save sends only what changed since. */
  const stored = useRef(draft);
  /** The answer to "just this one, or the ones after it too?", kept while the panel is open. */
  const [scope, setScope] = useState<EditScope | null>(null);
  const [asking, setAsking] = useState(false);

  async function save(chosen: EditScope | null = scope): Promise<boolean> {
    const pending = unsaved.current;
    // A task can't lose its title, nor a repeating one its date; it saves again once there is one.
    if (!pending || pending.title.trim() === "" || (pending.recurrence && pending.dueDate === "")) return true;
    unsaved.current = null;
    const changes = draftChanges(stored.current, pending);
    if (Object.keys(changes).length === 0) return true;
    // Left without an answer, a change stays with this one. A new rule always reaches the ones after it.
    const result = await updateTask(task.id, changes, changes.recurrence === undefined ? (chosen ?? "this") : undefined);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return false;
    }
    // Moving a weekly task to another day also moves its rule.
    const { recurrence } = result.data;
    stored.current = { ...pending, recurrence };
    if (!unsaved.current) setDraft((latest) => ({ ...latest, recurrence }));
    return true;
  }
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });

  useEffect(() => {
    if (!unsaved.current || asking) return;
    const timer = setTimeout(async () => {
      if (await latestSave.current()) setSaved(true);
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, asking]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), SAVED_STAYS_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  useEffect(() => () => void latestSave.current(), []);

  function change(patch: Partial<TaskDraft>) {
    const next = { ...draft, ...patch };
    unsaved.current = next;
    setDraft(next);
    const ruleChanged = draftChanges(stored.current, next).recurrence !== undefined;
    setAsking(task.recurrence !== null && !task.completed && !ruleChanged && scope === null);
  }

  function answer(chosen: EditScope) {
    setScope(chosen);
    setAsking(false);
  }

  /** Runs after pending edits, so moving a task never loses what was just typed. */
  const afterSaving = (action: () => void) => async () => {
    if (await save()) action();
  };

  return (
    <aside aria-label="Edit task" className="side-panel glass glass-strong scroll-quiet sticky top-8 flex max-h-[calc(100dvh-4rem)] min-w-0 flex-col gap-4 self-start overflow-y-auto rounded-panel p-6">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p role="status" className={`text-small flex flex-1 items-center gap-1.5 text-ink-2 transition-opacity duration-base ${saved ? "" : "opacity-0"}`}>
          {saved && (
            <>
              <Check aria-hidden strokeWidth={2.4} className="size-4 text-ok" />
              Saved
            </>
          )}
        </p>
        <StuckButton task={task} size="small" />
        <IconButton label="Close" onClick={onClose} icon={<X aria-hidden strokeWidth={1.8} className="size-4.5" />} />
      </div>
      {asking && (
        <div role="group" aria-labelledby="scope-question" className="fade-in flex flex-col gap-2.5 rounded-row bg-accent-soft p-4">
          <p id="scope-question" className="text-sm font-medium">This task repeats. Change which ones?</p>
          <div className="flex gap-2.5">
            <Button variant="quiet" size="small" onClick={() => answer("this")} className="flex-1">Just this one</Button>
            <Button variant="quiet" size="small" onClick={() => answer("future")} className="flex-1">This and future</Button>
          </div>
        </div>
      )}
      <TaskFields
        book={task.book}
        draft={draft}
        onChange={change}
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
        modules={modules}
      />
      <div className="flex gap-2.5">
        <Button onClick={afterSaving(onToggle)} className="flex-2 px-3!">
          {!task.completed && <Check aria-hidden strokeWidth={2.4} className="size-4.5" />}
          {task.completed ? "Reopen" : "Complete"}
        </Button>
        {!task.completed && <Button variant="quiet" onClick={afterSaving(onSnooze)} className="flex-1 px-3!">Tomorrow</Button>}
        <Button variant="danger" onClick={onDelete} className="flex-1 px-3!">Delete</Button>
      </div>
    </aside>
  );
}
