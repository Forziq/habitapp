"use client";

import { startTransition, useCallback, useEffect, useOptimistic, useRef, useState } from "react";
import { shortDate } from "@/lib/dates";
import { completeTask, deleteTask, reopenTask, restoreTask, snoozeTask, updateTask } from "@/server/actions/tasks";
import type { ActionResult } from "@/server/actions/result";
import type { TaskItem } from "@/server/services/tasks";
import { pressField } from "./shell/press";
import { useReading } from "./Reading";
import { useToast } from "./Toast";

/** A completed row stays this long, struck through, before it leaves. */
const DONE_STAYS_MS = 1500;
const NONE: ReadonlySet<number> = new Set();

type Leaving = { task: TaskItem; index: number };

/** Completing, reopening, moving and deleting tasks, each shown at once and with Undo. */
export function useTaskActions() {
  const toast = useToast();
  const { ask } = useReading();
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

  function run<T>(action: () => Promise<ActionResult<T>>, after?: { ok?: (result: ActionResult<T> & { ok: true }) => void; failed?: () => void }, hiddenId?: number) {
    startTransition(async () => {
      if (hiddenId !== undefined) hide(hiddenId);
      const result = await action();
      if (result.ok) after?.ok?.(result as ActionResult<T> & { ok: true });
      else {
        after?.failed?.();
        toast(result.error, { tone: "error" });
      }
    });
  }

  const undo = (onClick: () => void) => ({ action: { label: "Undo", onClick } });

  function reopen(task: TaskItem) {
    stopShowing(task.id);
    run(() => reopenTask(task.id));
  }

  return {
    /** `index` is the row's place in its list, where it stays until it leaves. */
    complete(task: TaskItem, index: number) {
      pressField();
      setLeaving((list) => [...list.filter((entry) => entry.task.id !== task.id), { task: { ...task, completed: true }, index }]);
      timers.current.set(task.id, setTimeout(() => stopShowing(task.id), DONE_STAYS_MS));
      run(
        () => completeTask(task.id),
        {
          ok: ({ data }) => {
            toast(data.nextDate ? `Task done · next ${shortDate(data.nextDate)}` : "Task done", undo(() => reopen(task)));
            ask(data.reading);
          },
          failed: () => stopShowing(task.id),
        },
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
      run(() => deleteTask(task.id), { ok: () => toast(task.recurrence && !task.completed ? "Task deleted, and it won't repeat" : "Task deleted", undo(() => run(() => restoreTask(task.id)))) }, task.id);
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
