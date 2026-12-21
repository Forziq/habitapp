"use client";

import { Calendar, GraduationCap, Inbox, LayoutGrid, Plus, Search, SlidersHorizontal, Sparkles, Sun, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { ListItem } from "@/server/services/lists";
import { useCapture } from "./Capture";
import { isCockpit } from "./cockpit/AppShell";
import { CockpitSidebar } from "./cockpit/CockpitBars";
import { HabitsIcon } from "./icons";
import { Logo } from "./Logo";
import { useSearch } from "./Search";

type Props = {
  dayEndHour: number;
  counts: { today: number; habits: number; upcoming: number; toSort: number };
  lists: ListItem[];
};

/** Desktop navigation. The cockpit has its own. */
export function Sidebar(props: Props) {
  const pathname = usePathname()!;
  return isCockpit(pathname) ? <CockpitSidebar /> : <PlainSidebar {...props} pathname={pathname} />;
}

/** Folds to icons below 1280 px and never animates on a page change. */
function PlainSidebar({ dayEndHour, counts, lists, pathname }: Props & { pathname: string }) {
  const openSearch = useSearch();
  const capture = useCapture();
  const inbox = lists.find((list) => list.isInbox);
  const own = lists.filter((list) => !list.isInbox);
  const icon = (Icon: LucideIcon) => <Icon aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />;
  const square = <span aria-hidden className="mx-1.5 size-2 shrink-0 rounded-[2px] bg-ink-3" />;

  return (
    <nav
      aria-label="Main"
      className="fixed inset-y-0 left-0 z-40 hidden w-(--sidebar) flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface px-3 py-5 desk:flex"
    >
      <p className="flex items-center gap-2.5 px-2.5 pb-4.5 pt-1 text-lg font-bold tracking-[-0.02em]">
        <Logo />
        <span className="max-wide:sr-only">Habit</span>
      </p>
      <button
        type="button"
        title="Capture"
        onClick={capture}
        className="mb-2 flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-3 text-control font-semibold text-on-accent transition-colors duration-fast hover:bg-accent-hover"
      >
        <Plus aria-hidden strokeWidth={2} className="size-4.5 shrink-0" />
        <span className="max-wide:sr-only">Capture</span>
      </button>
      <button
        type="button"
        title="Search or add"
        onClick={openSearch}
        className="mb-3 flex min-h-[38px] shrink-0 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-sm text-ink-3 transition-colors duration-fast hover:bg-raised max-wide:justify-center max-wide:px-0"
      >
        <Search aria-hidden strokeWidth={1.75} className="size-4 shrink-0" />
        <span className="max-wide:sr-only">Search or add</span>
        <kbd aria-hidden className="text-tick ml-auto max-wide:hidden">⌘K</kbd>
      </button>
      <Item href="/" label="Today" count={counts.today} active={pathname === "/"} icon={icon(Sun)} />
      <Item href="/track" label="Track" active={pathname.startsWith("/track")} icon={icon(LayoutGrid)} />
      <Item href="/inbox" label="To sort" count={counts.toSort} active={pathname === "/inbox"} icon={icon(Sparkles)} />
      <Item href="/habits" label="Habits" count={counts.habits} active={pathname.startsWith("/habits")} icon={icon(HabitsIcon)} />
      <Item href="/classes" label="Classes" active={pathname.startsWith("/classes")} icon={icon(GraduationCap)} />
      <Item href="/tasks/inbox" label="Inbox" count={inbox?.openCount ?? 0} active={pathname === "/tasks/inbox"} icon={icon(Inbox)} />
      <Item href="/tasks/upcoming" label="Upcoming" count={counts.upcoming} active={pathname === "/tasks/upcoming"} icon={icon(Calendar)} />
      {own.length > 0 && (
        <>
          <h2 className="text-label px-2.5 pb-2 pt-4.5 text-ink-3 max-wide:sr-only">Lists</h2>
          {own.map((list) => (
            <Item key={list.id} href={`/tasks/${list.id}`} label={list.name} count={list.openCount} active={pathname === `/tasks/${list.id}`} icon={square} />
          ))}
        </>
      )}
      <div className="flex-1" />
      <Item href="/settings" label="Settings" active={pathname.startsWith("/settings")} icon={icon(SlidersHorizontal)} />
      <p className="text-small px-2.5 pt-2.5 text-ink-3 max-wide:hidden">
        Day ends at <span className="mono">{String(dayEndHour).padStart(2, "0")}:00</span>
      </p>
    </nav>
  );
}

function Item({ href, label, count, active, icon }: { href: string; label: string; count?: number; active: boolean; icon: ReactNode }) {
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-10 shrink-0 items-center gap-2.5 rounded-control px-2.5 text-control transition-colors duration-fast max-wide:justify-center ${
        active ? "bg-accent-soft font-semibold text-accent-text" : "font-medium text-ink-2 hover:bg-raised"
      }`}
    >
      {icon}
      <span className="truncate max-wide:sr-only">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="mono ml-auto text-xs font-normal text-ink-3 max-wide:hidden">
          {count}
          <span className="sr-only"> open</span>
        </span>
      )}
    </Link>
  );
}
