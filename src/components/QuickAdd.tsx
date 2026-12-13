"use client";

import { Bell, List, Plus, Repeat } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { relativeDay } from "@/lib/dates";
import type { QuickAdd as Understood } from "@/lib/quick-add";
import { recurrenceLabel } from "@/lib/recurrence";
import { deleteTask, quickAddTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import { Badge } from "./Badge";
import { buttonClass } from "./Button";
import { fieldClass } from "./Field";
import { PriorityBadge } from "./TaskRow";
import { useToast } from "./Toast";

const MAX_LENGTH = 300;

type Reading = { today: string; lists: ListItem[]; defaultDate?: string | null };

/** The parser is only loaded once something is typed. The server reads the text again when it's added. */
export async function readQuickAdd(text: string, context: Reading): Promise<Understood> {
  const { parseQuickAdd } = await import("@/lib/quick-add");
  return parseQuickAdd(text, { ...context, now: new Date() });
}

/** What the text means so far, or null while it's empty. */
export function useUnderstood(text: string, { today, lists, defaultDate = null }: Reading): Understood | null {
  const [understood, setUnderstood] = useState<Understood | null>(null);
  const empty = text.trim() === "";
  useEffect(() => {
    if (empty) return;
    let stale = false;
    void readQuickAdd(text, { today, lists, defaultDate }).then((result) => {
      if (!stale) setUnderstood(result);
    });
    return () => {
      stale = true;
    };
  }, [empty, text, today, lists, defaultDate]);
  return empty ? null : understood;
}

/** "Fri 18 Dec 15:00" */
export function whenLabel({ dueDate, dueTime }: Pick<TaskItem, "dueDate" | "dueTime">, today: string): string {
  return dueDate ? [relativeDay(dueDate, today), dueTime].filter(Boolean).join(" ") : "";
}

const REMINDERS: Record<number, string> = { 0: "At the time", 15: "15 min before", 60: "1 h before", 1440: "1 day before" };

/** Everything that was understood, as chips. */
export function UnderstoodChips({ understood, today, lists }: { understood: Understood; today: string; lists: ListItem[] }) {
  const { dueDate, recurrence, listId, priority, reminderOffsetMin } = understood;
  const icon = "size-3.5";
  return (
    <>
      {dueDate && <Badge figure tone={understood.understood ? "accent" : "neutral"}>{whenLabel(understood, today)}</Badge>}
      {recurrence && (
        <Badge tone="accent">
          <Repeat aria-hidden strokeWidth={2} className={icon} />
          {recurrenceLabel(recurrence)}
        </Badge>
      )}
      {listId !== null && (
        <Badge>
          <List aria-hidden strokeWidth={2} className={icon} />
          {lists.find((list) => list.id === listId)?.name}
        </Badge>
      )}
      {priority > 0 && <PriorityBadge priority={priority} />}
      {reminderOffsetMin !== null && (
        <Badge>
          <Bell aria-hidden strokeWidth={2} className={icon} />
          {REMINDERS[reminderOffsetMin]}
        </Badge>
      )}
    </>
  );
}

/** Adds the task and says where it went, with Undo. Returns false if it couldn't. */
export function useQuickAdd(today: string) {
  const toast = useToast();
  return async (text: string, defaults?: { listId?: number; dueDate?: string | null }): Promise<boolean> => {
    const result = await quickAddTask(text, defaults);
    if (!result.ok) {
      toast(result.error, { tone: "error" });
      return false;
    }
    const task = result.data;
    const when = whenLabel(task, today);
    toast(`Added to ${task.listName === "Inbox" ? "the Inbox" : task.listName}${when ? ` · ${when}` : ""}`, {
      action: {
        label: "Undo",
        onClick: async () => {
          const undone = await deleteTask(task.id);
          if (!undone.ok) toast(undone.error, { tone: "error" });
        },
      },
    });
    return true;
  };
}

/** How much of the window's bottom the on-screen keyboard covers. */
function useKeyboardHeight(active: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) return;
    const measure = () => setHeight(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, [active]);
  return active ? height : 0;
}

type Props = {
  today: string;
  lists: ListItem[];
  /** What the view adds when the text doesn't say. */
  defaults: { listId: number; dueDate: string | null };
  placeholder: string;
  /** "dock" is the phone's bar above the tab bar, "field" a line in the page. */
  look: "dock" | "field";
  className?: string;
};

/** One line that reads plain English, with what it understood shown before it's added. */
export function QuickAdd({ today, lists, defaults, placeholder, look, className = "" }: Props) {
  const add = useQuickAdd(today);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const understood = useUnderstood(text, { today, lists, defaultDate: defaults.dueDate });
  const keyboard = useKeyboardHeight(look === "dock" && focused);

  async function submit(event: FormEvent) {
    event.preventDefault();
    input.current?.focus();
    if (text.trim() === "") return;
    // Empty at once, so the next one can be typed. If it couldn't be added, the words come back.
    setText("");
    if (!(await add(text, defaults))) setText((typed) => typed || text);
  }

  const preview = (
    <div aria-live="polite" className={understood ? `fade-in flex flex-wrap items-center gap-1.5 ${look === "dock" ? "pb-2" : "pt-2"}` : "hidden"}>
      {understood && (
        <>
          <UnderstoodChips understood={understood} today={today} lists={lists} />
          <span className="text-small min-w-0 max-w-full truncate text-ink-2">{understood.title || "Add a title too"}</span>
        </>
      )}
    </div>
  );
  const field = (
    <input
      ref={input}
      aria-label="Add a task"
      value={text}
      maxLength={MAX_LENGTH}
      autoComplete="off"
      enterKeyHint="done"
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={`${fieldClass} min-w-0 flex-1 text-ellipsis ${look === "field" ? "pr-18" : ""}`}
    />
  );

  if (look === "dock") {
    return (
      <form
        data-dock
        onSubmit={submit}
        style={keyboard > 0 ? ({ "--dock-bottom": `${keyboard}px` } as CSSProperties) : undefined}
        className={`m-0! fixed inset-x-0 bottom-[var(--dock-bottom,calc(59px+max(8px,calc(env(safe-area-inset-bottom)-8px))))] z-30 border-t border-line bg-surface px-4 py-2.5 desk:hidden ${className}`}
      >
        {preview}
        <div className="flex gap-2">
          {field}
          <button type="submit" aria-label="Add" className={`${buttonClass()} size-11 px-0!`}>
            <Plus aria-hidden strokeWidth={1.75} className="size-5" />
          </button>
        </div>
      </form>
    );
  }
  return (
    <form onSubmit={submit} className={`max-desk:hidden ${className}`}>
      <div className="relative flex">
        {field}
        <button type="submit" className="text-data absolute inset-y-0 right-0 rounded-control px-3 text-ink-3 hover:text-ink">
          Enter<span className="sr-only"> to add</span>
        </button>
      </div>
      {preview}
    </form>
  );
}
