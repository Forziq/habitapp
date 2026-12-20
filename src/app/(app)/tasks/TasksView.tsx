"use client";

import { ChevronRight, Plus, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { startTransition, useEffect, useOptimistic, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { SectionLabel } from "@/components/Card";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { QuickAdd } from "@/components/QuickAdd";
import { EventRow } from "@/components/ScheduleRow";
import { Sheet } from "@/components/Sheet";
import { SortableGroup } from "@/components/SortableGroup";
import { TaskRow } from "@/components/TaskRow";
import { useToast } from "@/components/Toast";
import { useIsDesktop } from "@/components/useIsDesktop";
import { useTaskActions } from "@/components/useTaskActions";
import { shortDate, weekdayName } from "@/lib/dates";
import { addDays } from "@/lib/day";
import { reorderTasks } from "@/server/actions/tasks";
import type { EventOnDay } from "@/server/services/calendars";
import type { ListItem } from "@/server/services/lists";
import type { TaskItem } from "@/server/services/tasks";
import type { TemplateItem } from "@/server/services/templates";
import { ListsManager } from "./ListsManager";
import { EditTaskSheet, NewTaskSheet } from "./TaskForm";
import type { ModuleOption } from "./TaskFields";
import { TaskPanel } from "./TaskPanel";
import { Templates } from "./Templates";

type Props = {
  view: string;
  today: string;
  title: string;
  tasks: TaskItem[];
  completed: TaskItem[];
  lists: ListItem[];
  templates: TemplateItem[];
  /** Upcoming only: what's in the connected calendars, read-only. */
  events: EventOnDay[];
  counts: { today: number; upcoming: number };
  modules: ModuleOption[];
};

type Group = { key: string; name: string; date?: string; danger?: boolean; tasks: TaskItem[]; events: EventOnDay[] };

const EMPTY_TITLES: Record<string, string> = { today: "Nothing due today", upcoming: "Nothing upcoming" };

/** Overdue and due today, or one group per day that has a task or an event. */
function groupByDay(view: string, tasks: TaskItem[], events: EventOnDay[], today: string): Group[] {
  const groups = new Map<string, Group>();
  const groupFor = (date: string): Group => {
    const overdue = view === "today" && date < today;
    const key = overdue ? "overdue" : date;
    let group = groups.get(key);
    if (!group) {
      const name = overdue ? "Overdue" : date === today ? "Due today" : date === addDays(today, 1) ? "Tomorrow" : weekdayName(date);
      group = { key, name, date: overdue ? undefined : shortDate(date), danger: overdue, tasks: [], events: [] };
      groups.set(key, group);
    }
    return group;
  };
  // Tasks come in order already, so only events can open a group out of turn.
  for (const task of tasks) groupFor(task.dueDate!).tasks.push(task);
  if (events.length === 0) return [...groups.values()];
  for (const event of events) groupFor(event.date).events.push(event);
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function TasksView({ view, today, title, tasks, completed, lists, templates, events, counts, modules }: Props) {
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
  const [showingTemplates, setShowingTemplates] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [adding, setAdding] = useState(false);
  const [reordering, setReordering] = useState(false);
  const chips = useRef<HTMLElement>(null);

  const isSmart = view === "today" || view === "upcoming";
  const inboxId = lists.find((l) => l.isInbox)?.id ?? lists[0].id;
  const listId = /^\d+$/.test(view) ? Number(view) : inboxId;
  /** What a new task gets when nothing else is said. */
  const defaults = { listId, dueDate: view === "today" ? today : view === "upcoming" ? addDays(today, 1) : null };

  const shown = actions.visible(ordered);
  const open = shown.filter((t) => !t.completed);
  const done = actions.visible(completed, () => false);
  const editing = opened && ([...tasks, ...completed].find((t) => t.id === opened.id) ?? opened);

  useEffect(() => {
    const nav = chips.current;
    const active = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && active) nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, []);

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
      look="flat"
      layout={view === "upcoming" ? "day" : view === "today" ? "due" : "list"}
      index={shown.indexOf(task)}
      selected={desktop && editing?.id === task.id}
      onToggle={() => toggle(task)}
      onOpen={() => setOpened(task)}
      swipe={{ onDelete: () => actions.remove(task), onSnooze: () => actions.snooze(task) }}
      reorderControls={reorderControls}
    />
  );

  const chipItems = [
    { key: "inbox", name: "Inbox", count: lists.find((l) => l.isInbox)?.openCount },
    { key: "today", name: "Today", count: counts.today },
    { key: "upcoming", name: "Upcoming", count: counts.upcoming },
    ...lists.filter((l) => !l.isInbox).map((l) => ({ key: String(l.id), name: l.name, count: l.openCount })),
  ];

  return (
    <div className={`space-y-3.5 desk:space-y-4 ${desktop && editing ? "desk:pr-[332px]" : ""}`}>
      <PageHeader
        title={title}
        eyebrow={`${open.length} ${open.length === 1 ? "task" : "tasks"}`}
        actions={
          <>
            <Menu
              label="Lists and templates"
              icon={<SlidersHorizontal aria-hidden strokeWidth={1.75} className="size-5" />}
              items={[
                { label: "Edit lists", onSelect: () => setManagingLists(true) },
                { label: "Templates", onSelect: () => setShowingTemplates(true) },
              ]}
            />
            <IconButton label="Add task" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={1.75} className="size-5" />} />
          </>
        }
        desktopActions={
          <>
            <Button variant="quiet" onClick={() => setShowingTemplates(true)}>Templates</Button>
            <Button variant="quiet" onClick={() => setManagingLists(true)}>Edit lists</Button>
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden strokeWidth={1.75} className="size-5" />
              Add task
            </Button>
          </>
        }
      />

      <nav
        ref={chips}
        aria-label="Task views"
        className="relative -mx-4 flex gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none] desk:hidden"
      >
        {chipItems.map((item) => (
          <Chip key={item.key} href={`/tasks/${item.key}`} selected={item.key === view}>
            {item.name}
            {item.count ? (
              <span className={`mono ${item.key === view ? "" : "text-ink-3"}`}>
                {item.count}
                <span className="sr-only"> open</span>
              </span>
            ) : null}
          </Chip>
        ))}
      </nav>

      <QuickAdd look="field" today={today} lists={lists} defaults={defaults} placeholder="Add a task… “Essay feedback Wed 10am !med”" />
      <QuickAdd look="dock" today={today} lists={lists} defaults={defaults} placeholder={`Add to ${title}… “Fri 3pm”`} />

      {shown.length === 0 && events.length === 0 ? (
        <EmptyState title={EMPTY_TITLES[view] ?? `Nothing in ${title}`}>
          <Button variant="quiet" onClick={() => setAdding(true)}>Add a task</Button>
        </EmptyState>
      ) : isSmart ? (
        groupByDay(view, shown, events, today).map((group) => (
          <section key={group.key} aria-label={group.name} className="space-y-1.5">
            <div className="flex items-center justify-between px-1 desk:hidden">
              <SectionLabel tone={group.danger ? "danger" : undefined} trailing={group.danger && <Badge tone="danger" figure>{group.tasks.length}</Badge>}>
                {group.name}
              </SectionLabel>
              {group.date && <span className="text-data text-ink-3">{group.date}</span>}
            </div>
            <h2 className={`text-head flex items-baseline gap-2.5 px-1 max-desk:hidden ${group.danger ? "text-danger" : ""}`}>
              {group.name}
              {group.date && <span className="text-data font-normal text-ink-3">{group.date}</span>}
            </h2>
            <ListGroup label={group.name} look="flat">
              {group.events.map((event, index) => <EventRow key={`event ${index}`} event={event} look="flat" />)}
              {group.tasks.map((task) => row(task))}
            </ListGroup>
          </section>
        ))
      ) : (
        <div>
          <SortableGroup
            items={shown}
            label={title}
            look="flat"
            reordering={reordering}
            onReorder={reorder}
            nameOf={(task) => task.title}
            renderRow={(task, controls) => row(task, controls, "div")}
          />
          {shown.length > 1 && (
            <div className="flex items-center justify-between gap-3 px-1">
              <p className="text-small py-2 text-ink-3">
                <span className="desk:hidden">Press and hold a row to reorder.</span>
                <span className="max-desk:hidden">Drag a row to reorder.</span>
              </p>
              <Button variant="ghost" onClick={() => setReordering(!reordering)}>{reordering ? "Done" : "Reorder"}</Button>
            </div>
          )}
        </div>
      )}

      {!isSmart && done.length > 0 && (
        <section aria-labelledby="completed-heading">
          <h2 id="completed-heading">
            <button
              type="button"
              aria-expanded={showCompleted}
              onClick={() => setShowCompleted(!showCompleted)}
              className="text-label flex min-h-11 items-center gap-1.5 rounded-control px-1 text-ink-3 hover:text-ink"
            >
              <ChevronRight aria-hidden strokeWidth={1.75} className={`size-4 transition-transform duration-base ease-standard ${showCompleted ? "rotate-90" : ""}`} />
              Completed · {done.length}
            </button>
          </h2>
          {showCompleted && <ListGroup label="Completed tasks" look="flat">{done.map((task) => row(task))}</ListGroup>}
        </section>
      )}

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
      <Templates open={showingTemplates} onClose={() => setShowingTemplates(false)} templates={templates} lists={lists} today={today} />
      <Sheet open={managingLists} onClose={() => setManagingLists(false)} title="Lists" cancelLabel="Done">
        <ListsManager lists={lists} currentView={view} />
      </Sheet>
    </div>
  );
}
