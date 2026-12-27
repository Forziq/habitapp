"use client";

import { BookOpen, CircleCheck, Inbox, List, Plus, Repeat, Search as SearchIcon, SprayCan, UserRound, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, Fragment, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { shortDate } from "@/lib/dates";
import { BRAIN_WORDS, brainHref } from "@/lib/brain";
import { MEDIA_KIND_NAMES, mediaHref } from "@/lib/media";
import { perfumeHref } from "@/lib/perfumes";
import { personHref } from "@/lib/people";
import { searchAll } from "@/server/actions/search";
import type { ListItem } from "@/server/services/lists";
import type { SearchResults } from "@/server/services/search";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { fieldClass } from "./Field";
import { IconButton } from "./IconButton";
import { BRAIN_ICONS } from "./brain-icons";
import { MEDIA_ICONS } from "./media-icons";
import { findPages, type AppPage } from "./shell/pages";
import { recentPages } from "./shell/recent";
import { UnderstoodChips, useQuickAdd, useUnderstood } from "./QuickAdd";
import { Sheet } from "./Sheet";

const SearchContext = createContext<() => void>(() => {});

/** Opens the search sheet. */
export function useSearch(): () => void {
  return useContext(SearchContext);
}

const TYPING_PAUSE_MS = 120;
const MAX_TITLE = 200;
/** A lesson that shares one word with a new task isn't what Enter should open. Brain's own page shows those too. */
const FITS_WELL = 70;

/** Opens search from a page's header. */
export function SearchButton() {
  return <IconButton label="Search" onClick={useSearch()} icon={<SearchIcon aria-hidden strokeWidth={1.8} className="size-5" />} />;
}

/** The same with words, where there's room. */
export function SearchOrAddButton() {
  return (
    <Button variant="quiet" size="small" onClick={useSearch()}>
      <SearchIcon aria-hidden strokeWidth={1.8} className="size-4.5" />
      Search or add
    </Button>
  );
}

/** Search or add, from Track's header, the sidebar, the menu under Today's tab and ⌘K anywhere. */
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
      <Sheet open={open} onClose={() => setOpen(false)} title="Search or add" detent="large">
        <SearchPanel today={today} lists={lists} onClose={() => setOpen(false)} />
      </Sheet>
    </SearchContext.Provider>
  );
}

type Option = { key: string; group: string; label: string; detail?: ReactNode; Icon: LucideIcon; run: () => void };

function SearchPanel({ today, lists, onClose }: { today: string; lists: ListItem[]; onClose: () => void }) {
  const router = useRouter();
  const quickAdd = useQuickAdd(today);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: SearchResults } | null>(null);
  const [active, setActive] = useState(0);
  const [recent] = useState(recentPages);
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
  const ready = text === "" || found?.query === text;
  const toPage = (group: string) => ({ href, label, within, Icon }: AppPage) => ({ key: `page-${href}`, group, label, detail: within, Icon, run: () => open(href) });
  const options: Option[] = [
    ...(text === "" ? recent.map(toPage("Recent pages")) : findPages(text).map(toPage("Pages"))),
    ...(results?.habits ?? []).map((habit) => ({ key: `habit-${habit.id}`, group: "Habits", label: habit.name, Icon: Repeat, run: () => open(`/habits/${habit.id}`) })),
    ...(results?.tasks ?? []).map((task) => ({
      key: `task-${task.id}`,
      group: "Tasks",
      label: task.title,
      detail: [task.listName, task.dueDate && shortDate(task.dueDate)].filter(Boolean).join(" · "),
      Icon: CircleCheck,
      run: () => open(`/tasks/${task.listId}?task=${task.id}`),
    })),
    ...(results?.lists ?? []).map((item) => ({ key: `list-${item.id}`, group: "Lists", label: item.name, Icon: List, run: () => open(`/tasks/${item.isInbox ? "inbox" : item.id}`) })),
    ...(results?.books ?? []).map((book) => ({ key: `book-${book.id}`, group: "Books", label: book.title, detail: book.creator || undefined, Icon: BookOpen, run: () => open(`/brain/books/${book.id}`) })),
    ...(results?.media ?? []).map((item) => ({ key: `media-${item.id}`, group: "Films, shows and games", label: item.title, detail: [MEDIA_KIND_NAMES[item.kind], item.creator].filter(Boolean).join(" · "), Icon: MEDIA_ICONS[item.kind], run: () => open(mediaHref(item)) })),
    ...(results?.perfumes ?? []).map((perfume) => ({ key: `perfume-${perfume.id}`, group: "Perfumes", label: perfume.title, detail: perfume.house || undefined, Icon: SprayCan, run: () => open(perfumeHref(perfume.id)) })),
    ...(results?.reading ?? []).map((entry) => ({ key: `reading-${entry.id}`, group: "What you read", label: entry.text, detail: `${entry.bookTitle} · ${shortDate(entry.date)}`, Icon: BookOpen, run: () => open(`/brain/books/${entry.bookId}`) })),
    ...(results?.people ?? []).map((person) => ({ key: `person-${person.id}`, group: "People", label: person.name, detail: person.detail || undefined, Icon: UserRound, run: () => open(personHref(person.id)) })),
    ...(results?.brain ?? []).filter(({ score }) => score >= FITS_WELL).map((item) => ({ key: `brain-${item.id}`, group: "Brain", label: item.text, detail: BRAIN_WORDS[item.kind].one, Icon: BRAIN_ICONS[item.kind], run: () => open(brainHref(item)) })),
    ...(text !== ""
      ? [
          {
            key: "add",
            group: "Add as a task",
            label: understood?.title || text,
            detail: (
              <span className="mt-1.5 flex flex-wrap gap-1.5">
                {understood && <UnderstoodChips understood={understood} today={today} lists={lists} />}
                {understood?.listId == null && (
                  <Badge>
                    <Inbox aria-hidden strokeWidth={1.8} className="size-3.5" />
                    Inbox
                  </Badge>
                )}
              </span>
            ),
            Icon: Plus,
            run: add,
          },
        ]
      : []),
  ];
  const current = Math.min(active, options.length - 1);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(options.length - 1, Math.max(0, current + (e.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      list.current?.querySelectorAll("[role=option]")[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // While results are on their way, Enter must not add what may well exist.
      if (ready) options[current]?.run();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <SearchIcon aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
        <input
          data-autofocus
          type="search"
          role="combobox"
          aria-label="Search pages, habits, tasks, lists, people, Brain, books and films, or add a task"
          aria-expanded={options.length > 0}
          aria-controls={id}
          aria-activedescendant={options.length > 0 ? `${id}-${current}` : undefined}
          autoComplete="off"
          enterKeyHint="go"
          maxLength={MAX_TITLE}
          placeholder="Find or add something"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`}
        />
      </div>
      {options.length > 0 ? (
        <ul ref={list} id={id} role="listbox" aria-label="Results" className="flex flex-col">
          {options.map(({ key, group, label, detail, Icon, run }, index) => {
            const adds = key === "add";
            const selected = index === current;
            return (
              <Fragment key={key}>
                {group !== options[index - 1]?.group && <li role="presentation" className={`eyebrow pb-2 text-ink-2! ${index > 0 ? "pt-4" : ""}`}>{group}</li>}
                <li
                  id={`${id}-${index}`}
                  role="option"
                  aria-selected={selected}
                  onClick={run}
                  onPointerMove={() => setActive(index)}
                  className={`flex min-h-14 cursor-pointer gap-3 ${adds ? "items-start rounded-row border p-3.5" : "-mx-2 items-center rounded-field px-2 py-2"} ${
                    selected ? `bg-accent-soft ${adds ? "border-accent" : ""}` : adds ? "border-line bg-fill" : ""
                  }`}
                >
                  {adds ? (
                    <Icon aria-hidden strokeWidth={2} className="mt-0.5 size-5 shrink-0" />
                  ) : (
                    <span className="row grid size-10 shrink-0 place-items-center rounded-field text-ink-2"><Icon aria-hidden strokeWidth={1.8} className="size-5" /></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium wrap-anywhere">{label}</span>
                    {detail && <span className="text-small block text-ink-2">{detail}</span>}
                  </span>
                </li>
              </Fragment>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-ink-2">No match? Enter adds it as a task.</p>
      )}
    </div>
  );
}
