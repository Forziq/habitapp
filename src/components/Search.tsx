"use client";

import { List, ListChecks, Plus, Search as SearchIcon, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { shortDate } from "@/lib/dates";
import { searchAll } from "@/server/actions/search";
import type { ListItem } from "@/server/services/lists";
import type { SearchResults } from "@/server/services/search";
import { fieldClass } from "./Field";
import { IconButton } from "./IconButton";
import { HabitsIcon } from "./icons";
import { UnderstoodChips, useQuickAdd, useUnderstood } from "./QuickAdd";
import { Sheet } from "./Sheet";

const SearchContext = createContext<() => void>(() => {});

/** Opens the search sheet. */
export function useSearch(): () => void {
  return useContext(SearchContext);
}

const TYPING_PAUSE_MS = 120;
const MAX_TITLE = 200;

/** Opens search from a page's header. */
export function SearchButton() {
  return <IconButton label="Search" onClick={useSearch()} icon={<SearchIcon aria-hidden strokeWidth={1.75} className="size-5" />} />;
}

/** Search or add, from Track's header, the sidebar and ⌘K anywhere. */
export function SearchProvider({ today, lists, children }: { today: string; lists: ListItem[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      // Another sheet may hold unsaved input, so it stays in front.
      if (!document.querySelector("dialog[open]")) setOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <SearchContext.Provider value={show}>
      {children}
      <Sheet open={open} onClose={() => setOpen(false)} title="Search or add" detent="large" cancelLabel="Close">
        <SearchPanel today={today} lists={lists} onClose={() => setOpen(false)} />
      </Sheet>
    </SearchContext.Provider>
  );
}

type Option = { key: string; label: string; detail?: ReactNode; Icon: LucideIcon; run: () => void };

function SearchPanel({ today, lists, onClose }: { today: string; lists: ListItem[]; onClose: () => void }) {
  const router = useRouter();
  const quickAdd = useQuickAdd(today);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: SearchResults } | null>(null);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const text = query.trim();
  const understood = useUnderstood(text, { today, lists });

  useEffect(() => {
    if (text === "") return;
    let stale = false;
    const timer = setTimeout(async () => {
      const results = await searchAll(text);
      if (stale) return;
      setFound({ query: text, results });
      setActive(0);
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text]);

  function open(href: string) {
    onClose();
    router.push(href);
  }

  function add() {
    onClose();
    void quickAdd(text);
  }

  const results = text === "" ? null : found?.results;
  const ready = found?.query === text;
  const hasDetails = understood !== null && (understood.dueDate ?? understood.listId ?? (understood.priority || null)) !== null;
  const addsTo = hasDetails ? (
    <span className="flex flex-wrap justify-end gap-1.5"><UnderstoodChips understood={understood} today={today} lists={lists} /></span>
  ) : (
    "New task in the Inbox"
  );
  const options: Option[] = [
    ...(results?.habits ?? []).map((habit) => ({ key: `habit-${habit.id}`, label: habit.name, detail: "Habit", Icon: HabitsIcon, run: () => open(`/habits/${habit.id}`) })),
    ...(results?.tasks ?? []).map((task) => ({
      key: `task-${task.id}`,
      label: task.title,
      detail: [task.listName, task.dueDate && shortDate(task.dueDate)].filter(Boolean).join(" · "),
      Icon: ListChecks,
      run: () => open(`/tasks/${task.listId}?task=${task.id}`),
    })),
    ...(results?.lists ?? []).map((item) => ({ key: `list-${item.id}`, label: item.name, detail: "List", Icon: List, run: () => open(`/tasks/${item.isInbox ? "inbox" : item.id}`) })),
    ...(text !== "" ? [{ key: "add", label: `Add “${understood?.title || text}”`, detail: addsTo, Icon: Plus, run: add }] : []),
  ];
  const current = Math.min(active, options.length - 1);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(options.length - 1, Math.max(0, current + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // While results are on their way, Enter must not add what may well exist.
      if (ready) options[current]?.run();
    }
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <SearchIcon aria-hidden strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
        <input
          data-autofocus
          type="search"
          role="combobox"
          aria-label="Search habits, tasks and lists, or add a task"
          aria-expanded={options.length > 0}
          aria-controls={id}
          aria-activedescendant={options.length > 0 ? `${id}-${current}` : undefined}
          autoComplete="off"
          enterKeyHint="go"
          maxLength={MAX_TITLE}
          placeholder="Habits, tasks and lists"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          className={`${fieldClass} appearance-none pl-10 [&::-webkit-search-cancel-button]:hidden`}
        />
      </div>
      {options.length > 0 ? (
        <ul ref={list} id={id} role="listbox" aria-label="Results" className="overflow-hidden rounded-card border border-line">
          {options.map(({ key, label, detail, Icon, run }, index) => (
            <li
              key={key}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === current}
              onClick={run}
              onPointerMove={() => setActive(index)}
              className={`flex min-h-12 cursor-pointer items-center gap-3 border-t border-line px-3.5 py-2 first:border-t-0 ${index === current ? "bg-raised" : "bg-surface"}`}
            >
              <Icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <span className="text-small max-w-[45%] shrink-0 truncate text-ink-3">{detail}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-small px-1 text-ink-2">Type to find something. If there&apos;s no match, Enter adds it as a task.</p>
      )}
    </div>
  );
}
