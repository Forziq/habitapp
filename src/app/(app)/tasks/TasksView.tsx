"use client";

import { ArrowDownUp, Cake, Calendar, ChevronRight, ClipboardPaste, Hash, Hourglass, LayoutTemplate, List, ListChecks, Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useRef, useState, type ReactNode } from "react";
import { useAi } from "@/components/Ai";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu, type MenuItem } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { QuickAdd } from "@/components/QuickAdd";
import { SearchButton } from "@/components/Search";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { TaskRow } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { useIsDesktop } from "@/components/useIsDesktop";
import { useTaskActions } from "@/components/useTaskActions";
import { weekdayName } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { reorderTasks } from "@/server/actions/tasks";
import type { EventOnDay } from "@/server/services/calendars";
import type { DayMark } from "@/server/services/day-marks";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import { ListsManager } from "./ListsManager";
import { PasteSheet } from "./PasteSheet";
import { EditTaskSheet, NewTaskSheet } from "./TaskForm";
import type { ModuleOption } from "./TaskFields";
import { TaskPanel } from "./TaskPanel";

type Props = {
  view: string;
  today: string;
  title: string;
  tasks: TaskItem[];
  completed: TaskItem[];
  lists: ListItem[];
  /** Upcoming only: what's in the connected calendars, read-only. */
  events: EventOnDay[];
  /** Upcoming only: birthdays and countdowns. */
  marks: DayMark[];
  counts: { today: number; upcoming: number };
  modules: ModuleOption[];
};

type Group = { key: string; name: string; title: string; tasks: TaskItem[]; events: EventOnDay[]; marks: DayMark[] };

const EMPTY_TITLES: Record<string, string> = { today: "Nothing due today", upcoming: "Nothing upcoming" };

/** Overdue and due today, or one group per day that has a task or an event. */
function groupByDay(view: string, tasks: TaskItem[], events: EventOnDay[], marks: DayMark[], today: string): Group[] {
  const groups = new Map<string, Group>();
  const groupFor = (date: string): Group => {
    const overdue = view === "today" && date < today;
    const key = overdue ? "overdue" : date;
    let group = groups.get(key);
    if (!group) {
      const day = overdue ? "Overdue" : date === today ? "Due today" : date === addDays(today, 1) ? "Tomorrow" : weekdayName(date);
      // "Tomorrow, Sat 19", "Monday 21"
      const title = overdue || date === today ? day : date === addDays(today, 1) ? `${day}, ${weekdayName(date).slice(0, 3)} ${Number(date.slice(8))}` : `${day} ${Number(date.slice(8))}`;
      group = { key, name: day, title, tasks: [], events: [], marks: [] };
      groups.set(key, group);
    }
    return group;
  };
  // Tasks come in order already, so only events can open a group out of turn.
  for (const task of tasks) groupFor(task.dueDate!).tasks.push(task);
  if (events.length + marks.length === 0) return [...groups.values()];
  for (const event of events) groupFor(event.date).events.push(event);
  for (const mark of marks) groupFor(mark.date).marks.push(mark);
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function TasksView({ view, today, title, tasks, completed, lists, events, marks, counts, modules }: Props) {
  const toast = useToast();
  const desktop = useIsDesktop();
  const actions = useTaskActions();
  const [ordered, setOrder] = useOptimistic(tasks, (state, ids: number[]) =>
    ids.map((id) => state.find((t) => t.id === id)!).filter(Boolean),
  );
  // Kept as it was opened, because an edit can move the task out of this view.
  const [opened, setOpened] = useState<TaskItem | null>(null);
  // A search result links to its task as ?task=12.
  const linked = useSearchParams()!.get("task");
  const [followed, setFollowed] = useState<string | null>(null);
  if (linked !== followed) {
    setFollowed(linked);
    setOpened([...tasks, ...completed].find((t) => String(t.id) === linked) ?? null);
  }
  const [managingLists, setManagingLists] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [reordering, setReordering] = useState(false);
  const ai = useAi();
  const router = useRouter();

  const isSmart = view === "today" || view === "upcoming";
  const inboxId = lists.find((l) => l.isInbox)?.id ?? lists[0].id;
  const listId = /^\d+$/.test(view) ? Number(view) : inboxId;
  /** What a new task gets when nothing else is said. */
  const defaults = { listId, dueDate: view === "today" ? today : view === "upcoming" ? addDays(today, 1) : null };

  const shown = actions.visible(ordered);
  const open = shown.filter((t) => !t.completed);
  const done = actions.visible(completed, () => false);
  const editing = opened && ([...tasks, ...completed].find((t) => t.id === opened.id) ?? opened);

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderTasks(listId, ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function toggle(task: TaskItem) {
    if (task.completed) actions.reopen(task);
    else actions.complete(task, shown.indexOf(task));
  }

  function close() {
    setOpened(null);
    if (linked) window.history.replaceState(null, "", window.location.pathname);
  }

  const closing = (action: (task: TaskItem) => void) => () => {
    close();
    if (editing) action(editing);
  };

  // J and K move through the list, X completes, T moves to tomorrow, Backspace deletes, Esc closes.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (!desktop || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && editing) {
        close();
        return;
      }
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      const key = e.key.toLowerCase();
      const at = editing ? open.findIndex((t) => t.id === editing.id) : -1;
      const act = (action: (task: TaskItem) => void) => {
        if (at < 0) return;
        e.preventDefault();
        action(open[at]);
        setOpened(open[at + 1] ?? open[at - 1] ?? null);
      };
      if (key === "j") setOpened(open[Math.min(open.length - 1, at + 1)] ?? null);
      else if (key === "k") setOpened(open[Math.max(0, at - 1)] ?? null);
      else if (key === "x") act(toggle);
      else if (key === "t") act(actions.snooze);
      else if (key === "backspace" || key === "delete") act(actions.remove);
    };
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const row = (task: TaskItem, reorderControls?: ReactNode, as?: "div") => (
    <TaskRow
      key={task.id}
      as={as}
      task={task}
      today={today}
      layout={view === "upcoming" ? "day" : view === "today" ? "due" : "list"}
      selected={desktop && editing?.id === task.id}
      onToggle={() => toggle(task)}
      onOpen={() => setOpened(task)}
      swipe={{ onDelete: () => actions.remove(task), onSnooze: () => actions.snooze(task) }}
      reorderControls={reorderControls}
    />
  );

  const ownLists = lists.filter((l) => !l.isInbox);
  const own = ownLists.some((l) => String(l.id) === view);
  const chips = [
    { key: "inbox", name: "Inbox", count: lists.find((l) => l.isInbox)?.openCount },
    { key: "today", name: "Today", count: counts.today },
    { key: "upcoming", name: "Upcoming", count: counts.upcoming },
  ];
  const overdue = view === "today" ? open.filter((t) => t.dueDate! < today).length : 0;
  const summary = view === "today" ? `${open.length - overdue} due${overdue > 0 ? `, ${overdue} overdue` : ""}` : `${open.length} open`;

  const newTask: MenuItem = { label: "New task", icon: Plus, onSelect: () => setAdding(true) };
  const pasteItem: MenuItem[] = ai.ready ? [{ label: "Paste text", icon: ClipboardPaste, onSelect: () => setPasting(true) }] : [];
  const reorderItem: MenuItem[] = !isSmart && shown.length > 1 ? [{ label: "Reorder", icon: ArrowDownUp, onSelect: () => setReordering(true) }] : [];
  const editLists: MenuItem = { label: "Edit lists", icon: List, onSelect: () => setManagingLists(true) };
  const phoneMenu: MenuItem[] = [
    newTask,
    ...pasteItem,
    ...ownLists.map((l) => ({ label: l.openCount > 0 ? `${l.name} · ${l.openCount}` : l.name, icon: Hash, onSelect: () => router.push(`/tasks/${l.id}`) })),
    editLists,
    ...reorderItem,
    { label: "Templates", icon: LayoutTemplate, onSelect: () => router.push("/tasks/templates") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        phoneTitle={own ? title : "Tasks"}
        back={own ? { href: "/tasks/inbox", label: "Tasks" } : { href: "/track", label: "Track" }}
        subtitle={open.length > 0 && <span className={own ? "" : "max-desk:hidden"}>{summary}</span>}
        actions={
          <>
            <SearchButton />
            <Menu label="Lists and templates" items={phoneMenu} />
          </>
        }
        desktopActions={
          <>
            <Button variant="quiet" size="small" href="/tasks/templates">
              <LayoutTemplate aria-hidden strokeWidth={1.8} className="size-4.5" />
              Templates
            </Button>
            <Menu label="Lists and templates" items={[newTask, ...pasteItem, editLists, ...reorderItem]} />
          </>
        }
      />

      {!own && (
        <nav aria-label="Task views" className="flex flex-wrap gap-2 desk:hidden">
          {chips.map((item) => (
            <Chip key={item.key} href={`/tasks/${item.key}`} selected={item.key === view}>
              {item.name}
              {item.count ? (
                <span className="mono">
                  {item.count}
                  <span className="sr-only"> open</span>
                </span>
              ) : null}
            </Chip>
          ))}
        </nav>
      )}

      <div className={desktop && editing ? "grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-6" : ""}>
        <div className="flex min-w-0 flex-col gap-6">
          <QuickAdd look="field" today={today} lists={lists} defaults={defaults} placeholder="Add a task… try “quiz prep mon 17:00 !!”" />
          <QuickAdd look="dock" today={today} lists={lists} defaults={defaults} placeholder="Add a task…" />

          {shown.length + events.length + marks.length === 0 ? (
            <EmptyState icon={ListChecks} title={EMPTY_TITLES[view] ?? `Nothing in ${title}`}>
              <Button variant="quiet" onClick={() => setAdding(true)}>
                <Plus aria-hidden strokeWidth={1.8} className="size-5" />
                Add a task
              </Button>
            </EmptyState>
          ) : isSmart ? (
            groupByDay(view, shown, events, marks, today).map((group, index) => (
              <Section key={group.key} label={group.name} title={group.title} node={index === (view === "today" && overdue > 0 ? 1 : 0) ? "filled" : "open"} aside={view === "today" && <span className="mono">{group.tasks.length}</span>}>
                <ListGroup label={group.name}>
                  {group.marks.map((mark) => <MarkLine key={mark.key} mark={mark} />)}
                  {group.events.map((event, at) => <EventLine key={`event ${at}`} event={event} />)}
                  {group.tasks.map((task) => row(task))}
                </ListGroup>
              </Section>
            ))
          ) : shown.length > 0 && (
            <div>
              <SortableGroup items={shown} label={title} reordering={reordering} onReorder={reorder} nameOf={(task) => task.title} renderRow={(task, controls) => row(task, controls, "div")} />
              {reordering && <Button variant="quiet" onClick={() => setReordering(false)} className="mt-3 w-full">Done</Button>}
            </div>
          )}

          {!isSmart && done.length > 0 && (
            <section aria-labelledby="completed-heading">
              <h2 id="completed-heading">
                <button type="button" aria-expanded={showCompleted} onClick={() => setShowCompleted(!showCompleted)} className="eyebrow flex min-h-11 items-center gap-2.5 rounded-field text-ink-2! hover:text-ink!">
                  <ChevronRight aria-hidden strokeWidth={2} className={`size-4 text-ink transition-transform duration-base ease-standard ${showCompleted ? "rotate-90" : ""}`} />
                  Completed <span className="mono">{done.length}</span>
                </button>
              </h2>
              {showCompleted && <ListGroup label="Completed tasks">{done.map((task) => row(task))}</ListGroup>}
            </section>
          )}
        </div>

      {desktop && editing && (
        <TaskPanel
          key={editing.id}
          task={editing}
          lists={lists}
          today={today}
          onClose={close}
          onDelete={closing(actions.remove)}
          onSnooze={closing(actions.snooze)}
          onToggle={closing(toggle)}
          modules={modules}
        />
      )}
      </div>
      <EditTaskSheet
        task={desktop ? null : editing}
        onClose={close}
        lists={lists}
        today={today}
        onDelete={closing(actions.remove)}
        onSnooze={editing?.completed ? undefined : closing(actions.snooze)}
        modules={modules}
      />
      <NewTaskSheet
        open={adding}
        onClose={() => setAdding(false)}
        lists={lists}
        today={today}
        defaults={defaults}
        modules={modules}
      />
      <PasteSheet open={pasting} onClose={() => setPasting(false)} lists={lists} today={today} />
      <Sheet open={managingLists} onClose={() => setManagingLists(false)} title="Your lists" primaryAction={{ label: "Done", onClick: () => setManagingLists(false) }}>
        <ListsManager lists={lists} currentView={view} />
      </Sheet>
    </div>
  );
}

/** A birthday or a countdown, with the way to its page. */
function MarkLine({ mark: { kind, title, note, time, href } }: { mark: DayMark }) {
  const Icon = kind === "birthday" ? Cake : Hourglass;
  return (
    <ListRow
      href={href}
      chevron={false}
      leading={<Icon aria-hidden strokeWidth={1.8} className="mx-1 size-4.5 text-ink-2" />}
      title={<span className="font-normal text-ink-2">{title}</span>}
      subtitle={note || undefined}
      trailing={<span className="mono text-small text-ink-2">{time ?? "All day"}</span>}
    />
  );
}

/** Read-only: it lives in someone else's calendar, so an icon stands where a task has its tick. */
function EventLine({ event }: { event: EventOnDay }) {
  return (
    <ListRow
      leading={<Calendar aria-hidden strokeWidth={1.8} className="mx-1 size-4.5 text-ink-2" />}
      title={<span className="font-normal text-ink-2">{event.title}</span>}
      trailing={<span className="mono text-small text-ink-2">{event.start ?? "All day"}</span>}
    />
  );
}
