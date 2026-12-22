"use client";

import { ArrowUp, Bell, Calendar, Clock, Flag, List, Repeat, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { relativeDay } from "@/lib/dates";
import type { QuickAdd as Understood } from "@/lib/quick-add";
import { recurrenceLabel } from "@/lib/recurrence";
import { deleteTask, quickAddTask } from "@/server/actions/tasks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import { Badge } from "./Badge";
import { buttonClass } from "./Button";
import { fieldClass } from "./Field";
import { PriorityMark } from "./TaskRow";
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
  const { dueDate, dueTime, recurrence, listId, priority, reminderOffsetMin } = understood;
  const chips: { Icon: LucideIcon; words: ReactNode }[] = [];
  if (dueDate) chips.push({ Icon: Calendar, words: relativeDay(dueDate, today) });
  if (dueDate && dueTime) chips.push({ Icon: Clock, words: <span className="mono">{dueTime}</span> });
  if (recurrence) chips.push({ Icon: Repeat, words: recurrenceLabel(recurrence) });
  if (listId !== null) chips.push({ Icon: List, words: lists.find((list) => list.id === listId)?.name });
  if (priority > 0) chips.push({ Icon: Flag, words: <PriorityMark priority={priority} /> });
  if (reminderOffsetMin !== null) chips.push({ Icon: Bell, words: REMINDERS[reminderOffsetMin] });
  return chips.map(({ Icon, words }, index) => (
    <Badge key={index}>
      <Icon aria-hidden strokeWidth={1.8} className="size-3.5" />
      {words}
    </Badge>
  ));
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

  const dock = look === "dock";
  return (
    <form
      data-dock={dock ? "" : undefined}
      onSubmit={submit}
      style={keyboard > 0 ? ({ "--dock-bottom": `${keyboard + 8}px` } as CSSProperties) : undefined}
      className={`glass flex flex-col gap-2 rounded-[18px] p-2 ${
        dock ? "glass-dock m-0! fixed inset-x-3 bottom-[var(--dock-bottom,calc(100px+max(0px,env(safe-area-inset-bottom)-20px)))] z-30 desk:hidden" : "glass-strong max-desk:hidden"
      } ${className}`}
    >
      <div aria-live="polite" className={understood ? "fade-in flex flex-wrap items-center gap-1.5 px-1 pt-1" : "hidden"}>
        {understood && (
          <>
            <UnderstoodChips understood={understood} today={today} lists={lists} />
            <span className="text-small min-w-0 max-w-full truncate text-ink-2">{understood.title || "Add a title too"}</span>
          </>
        )}
      </div>
      <div className="flex gap-2">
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
          className={`${fieldClass} min-w-0 flex-1 text-ellipsis`}
        />
        <button type="submit" aria-label="Add" className={`${buttonClass()} ${dock ? "size-12 px-0!" : ""}`}>
          {dock ? <ArrowUp aria-hidden strokeWidth={2} className="size-5" /> : "Add"}
        </button>
      </div>
    </form>
  );
}
