"use client";

import { Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { IconButton } from "@/components/IconButton";
import { useToast } from "@/components/Toast";
import { updateTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import { TaskFields, draftInput, taskDraft, type TaskDraft } from "./TaskFields";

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
};

/** Desktop: the open task on the right. Changes save by themselves, also when it closes. */
export function TaskPanel({ task, lists, today, onClose, onDelete, onSnooze, onToggle }: Props) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => taskDraft(task));
  const [saved, setSaved] = useState(false);
  const unsaved = useRef<TaskDraft | null>(null);

  async function save(): Promise<boolean> {
    const pending = unsaved.current;
    // A task can't lose its title; it saves again once there is one.
    if (!pending || pending.title.trim() === "") return true;
    unsaved.current = null;
    const result = await updateTask(task.id, draftInput(pending));
    if (!result.ok) toast(result.error, { tone: "error" });
    return result.ok;
  }
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });

  useEffect(() => {
    if (!unsaved.current) return;
    const timer = setTimeout(async () => {
      if (await latestSave.current()) setSaved(true);
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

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
  }

  /** Runs after pending edits, so moving a task never loses what was just typed. */
  const afterSaving = (action: () => void) => async () => {
    if (await save()) action();
  };

  return (
    <aside aria-label="Edit task" className="side-panel m-0! fixed inset-y-0 right-0 z-30 flex w-[340px] flex-col gap-3.5 overflow-y-auto border-l border-line bg-surface p-6">
      <div className="flex min-h-11 shrink-0 items-center justify-between">
        <p role="status" className={`text-small flex items-center gap-1.5 text-ink-3 transition-opacity duration-base ${saved ? "" : "opacity-0"}`}>
          {saved && (
            <>
              <Check aria-hidden strokeWidth={1.75} className="size-4 text-accent-text" />
              Saved
            </>
          )}
        </p>
        <IconButton variant="plain" label="Close" onClick={onClose} icon={<X aria-hidden strokeWidth={1.75} className="size-5" />} className="-mr-2.5" />
      </div>
      <TaskFields panel draft={draft} onChange={change} lists={lists} today={today} />
      <div className="mt-auto flex gap-2 pt-3">
        <Button variant="ghost" onClick={onDelete} className="mr-auto text-danger!">Delete</Button>
        {!task.completed && <Button variant="quiet" onClick={afterSaving(onSnooze)}>Tomorrow</Button>}
        <Button onClick={afterSaving(onToggle)}>{task.completed ? "Reopen" : "Complete"}</Button>
      </div>
    </aside>
  );
}
