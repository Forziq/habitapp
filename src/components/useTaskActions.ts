"use client";

import { startTransition, useCallback, useEffect, useOptimistic, useRef, useState } from "react";
import { deleteTask, restoreTask, setTaskCompleted, snoozeTask, updateTask } from "@/server/actions/tasks";
import type { ActionResult } from "@/server/actions/result";
import type { TaskItem } from "@/server/services/tasks";
import { useToast } from "./Toast";

/** A completed row stays this long, struck through, before it leaves. */
const DONE_STAYS_MS = 1500;
const NONE: ReadonlySet<number> = new Set();

type Leaving = { task: TaskItem; index: number };

/** Completing, reopening, moving and deleting tasks, each shown at once and with Undo. */
export function useTaskActions() {
  const toast = useToast();
  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const [hidden, hide] = useOptimistic(NONE, (ids, id: number) => new Set(ids).add(id));
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const stopShowing = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setLeaving((list) => list.filter(({ task }) => task.id !== id));
  }, []);

  function run(action: () => Promise<ActionResult>, after?: { ok?: () => void; failed?: () => void }, hiddenId?: number) {
    startTransition(async () => {
      if (hiddenId !== undefined) hide(hiddenId);
      const result = await action();
      if (result.ok) after?.ok?.();
      else {
        after?.failed?.();
        toast(result.error, { tone: "error" });
      }
    });
  }

  const undo = (onClick: () => void) => ({ action: { label: "Undo", onClick } });

  function reopen(task: TaskItem) {
    stopShowing(task.id);
    run(() => setTaskCompleted(task.id, false));
  }

  return {
    /** `index` is the row's place in its list, where it stays until it leaves. */
    complete(task: TaskItem, index: number) {
      setLeaving((list) => [...list.filter((entry) => entry.task.id !== task.id), { task: { ...task, completed: true }, index }]);
      timers.current.set(task.id, setTimeout(() => stopShowing(task.id), DONE_STAYS_MS));
      run(
        () => setTaskCompleted(task.id, true),
        { ok: () => toast("Task done", undo(() => reopen(task))), failed: () => stopShowing(task.id) },
        task.id,
      );
    },

    reopen,

    snooze(task: TaskItem) {
      run(
        () => snoozeTask(task.id),
        { ok: () => toast("Moved to tomorrow", undo(() => run(() => updateTask(task.id, { dueDate: task.dueDate, dueTime: task.dueTime, reminderOffsetMin: task.reminderOffsetMin })))) },
        task.id,
      );
    },

    remove(task: TaskItem) {
      run(() => deleteTask(task.id), { ok: () => toast("Task deleted", undo(() => run(() => restoreTask(task.id)))) }, task.id);
    },

    /** The list as it should look now: gone rows removed, just-completed ones still in place. */
    visible(tasks: TaskItem[], belongs: (task: TaskItem) => boolean = () => true): TaskItem[] {
      const leavingIds = new Set(leaving.map(({ task }) => task.id));
      const shown = tasks.filter((task) => !hidden.has(task.id) && !leavingIds.has(task.id));
      for (const { task, index } of [...leaving].sort((a, b) => a.index - b.index)) {
        if (belongs(task)) shown.splice(Math.min(index, shown.length), 0, task);
      }
      return shown;
    },
  };
}
