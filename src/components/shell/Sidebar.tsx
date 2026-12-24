"use client";

import { Moon, Search, Settings, Sun, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { useSearch } from "@/components/Search";
import { useToast } from "@/components/Toast";
import { updateSettings } from "@/server/actions/settings";
import type { TradingSide } from "@/lib/trading";
import type { ListItem } from "@/server/services/lists";
import { BrainIcon, GrowIcon, LayersMark, TodayIcon, TrackIcon } from "./icons";
import { BRAIN_PLACES, GROW_PLACES, isAlone, placeHref, spaceOf, TRACK_PLACES, type PlaceName } from "./places";
import { pressField } from "./press";

type Props = {
  counts: { today: number; upcoming: number; toSort: number; habitsDone: number; habitsDue: number; tasks: number };
  lists: ListItem[];
  tradingSide: TradingSide;
  demo: boolean;
};

/** On the 76 px rail a name shows beside its icon on hover and focus. */
const TIP =
  "wide:hidden pointer-events-none absolute left-full top-1/2 z-10 ml-2 -translate-y-1/2 whitespace-nowrap rounded-field bg-surface px-3 py-2 text-sm font-medium text-ink opacity-0 shadow-menu transition-opacity duration-fast group-hover:opacity-100 group-focus-visible:opacity-100";
const SPACE = "group relative flex h-14 shrink-0 items-center gap-3.5 rounded-2xl border px-4 text-control font-medium transition-colors duration-fast max-wide:justify-center max-wide:px-0";
const FOOT = "group relative flex h-11 shrink-0 items-center gap-2.5 rounded-field px-3 text-sm font-medium transition-colors duration-fast max-wide:justify-center max-wide:px-0 max-wide:text-ink";

/**
 * Desktop navigation on frosted glass: the spaces, and the places of the one that is open, with the lists under
 * Tasks. Folds to a rail of icons below 1280 px. Search, settings and the theme stay at the foot.
 */
export function Sidebar({ counts, lists, tradingSide, demo }: Props) {
  const pathname = usePathname()!;
  const openSearch = useSearch();
  const settings = pathname.startsWith("/settings");
  const space = settings ? null : spaceOf(pathname);
  const figures: Partial<Record<PlaceName, string | number>> = {
    sort: counts.toSort || "",
    habits: counts.habitsDue > 0 ? `${counts.habitsDone}/${counts.habitsDue}` : "",
    tasks: counts.tasks || "",
  };
  const inbox = lists.find((list) => list.isInbox);
  const taskViews = [
    { href: "/tasks/inbox", label: "Inbox", count: inbox?.openCount ?? 0 },
    { href: "/tasks/today", label: "Today", count: counts.today },
    { href: "/tasks/upcoming", label: "Upcoming", count: counts.upcoming },
    ...lists.filter((list) => !list.isInbox).map((list) => ({ href: `/tasks/${list.id}`, label: list.name, count: list.openCount })),
  ];

  if (isAlone(pathname)) return null;
  return (
    <div className="glass scroll-quiet fixed inset-y-0 left-0 z-40 hidden w-(--sidebar) flex-col gap-6 border-y-0! border-l-0! px-4 py-7 wide:overflow-y-auto max-wide:px-2.5 desk:flex">
      <p className="flex h-10 shrink-0 items-center gap-2.5 px-3 text-[1.0625rem] font-semibold tracking-[-0.02em] max-wide:justify-center max-wide:px-0">
        <LayersMark />
        <span className="max-wide:sr-only">Life OS</span>
        {demo && <Badge tone="dashed" className="max-wide:hidden">Demo</Badge>}
      </p>
      <nav aria-label="Main" className="flex flex-col gap-1.5">
        <Space href="/" label="Today" current={space === "today"} Icon={TodayIcon} />
        <Space href="/track" label="Track" current={space === "track"} Icon={TrackIcon} />
        {space === "track" && (
          <div className="mb-1.5 ml-6.5 mt-0.5 flex flex-col gap-0.5 border-l border-edge pl-3 max-wide:hidden">
            {TRACK_PLACES.map(({ name, href, label, root, Icon }) => (
              <div key={name} className="contents">
                <Place href={placeHref({ name, href }, tradingSide)} label={label} figure={figures[name]} current={pathname.startsWith(root)} icon={<Icon aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />} />
                {name === "tasks" && pathname.startsWith("/tasks") && (
                  <div className="mb-1 ml-2 flex flex-col gap-0.5 border-l border-edge pl-3">
                    {taskViews.map((view) => <Place key={view.href} href={view.href} label={view.label} figure={view.count || ""} current={pathname === view.href} />)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        <Space href="/brain" label="Brain" current={space === "brain"} Icon={BrainIcon} />
        {space === "brain" && (
          <div className="mb-1.5 ml-6.5 mt-0.5 flex flex-col gap-0.5 border-l border-edge pl-3 max-wide:hidden">
            {BRAIN_PLACES.map(({ href, label, roots, Icon }) => (
              <Place key={href} href={href} label={label} current={roots.some((root) => pathname.startsWith(root))} icon={<Icon aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />} />
            ))}
          </div>
        )}
        <Space href="/grow" label="Grow" current={space === "grow"} Icon={GrowIcon} />
        {space === "grow" && (
          <div className="ml-6.5 mt-0.5 flex flex-col gap-0.5 border-l border-edge pl-3 max-wide:hidden">
            {GROW_PLACES.map(({ href, label, Icon }) => (
              <Place key={href} href={href} label={label} current={href === (pathname.startsWith("/grow/reviews") ? "/grow/reviews" : "/grow")} icon={<Icon aria-hidden strokeWidth={1.8} className="size-4.5 shrink-0" />} />
            ))}
          </div>
        )}
      </nav>
      <div className="mt-auto flex flex-col gap-1">
        <button type="button" onClick={openSearch} className={`${FOOT} text-ink-2 hover:bg-row max-wide:row`}>
          <Search aria-hidden strokeWidth={1.8} className="size-4.5" />
          <span className="max-wide:sr-only">Search or add</span>
          <kbd aria-hidden className="small-mono ml-auto text-ink-3 max-wide:hidden">⌘K</kbd>
          <span aria-hidden className={TIP}>Search or add</span>
        </button>
        <Link href="/settings" aria-current={settings ? "page" : undefined} className={`${FOOT} max-wide:mt-1 ${settings ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-row max-wide:row"}`}>
          <Settings aria-hidden strokeWidth={1.8} className="size-4.5" />
          <span className="max-wide:sr-only">Settings</span>
          <span aria-hidden className={TIP}>Settings</span>
        </Link>
        <ThemeSwitch />
      </div>
    </div>
  );
}

function Space({ href, label, current, Icon }: { href: string; label: string; current: boolean; Icon: LucideIcon }) {
  return (
    <Link
      href={href}
      prefetch
      aria-current={current ? "page" : undefined}
      className={`${SPACE} ${current ? "border-hairline bg-(--glass-strong) text-accent shadow-[0_0_0_1px_var(--outline),0_8px_20px_-14px_rgb(20_30_70/0.4)]" : "border-transparent text-ink-2 hover:bg-row hover:text-ink"}`}
    >
      <Icon aria-hidden strokeWidth={1.8} className="size-5.5 shrink-0" />
      <span className="max-wide:sr-only">{label}</span>
      {current && <span aria-hidden className="ml-auto size-1.5 rounded-full bg-accent ring-4 ring-accent-soft max-wide:hidden" />}
      <span aria-hidden className={TIP}>{label}</span>
    </Link>
  );
}

function Place({ href, label, figure, current, icon }: { href: string; label: string; figure?: string | number; current: boolean; icon?: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`flex min-h-11 items-center gap-2.5 rounded-field px-3 text-sm font-medium transition-colors duration-fast ${current ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-row"}`}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {figure !== undefined && figure !== "" && <span className="small-mono text-ink-3">{figure}</span>}
    </Link>
  );
}

/** Light or dark, saved like the choice in Settings. */
function ThemeSwitch() {
  const toast = useToast();

  async function change() {
    const { dataset } = document.documentElement;
    const before = dataset.theme;
    const dark = before === "dark" || (before === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const theme = dark ? "light" : "dark";
    dataset.theme = theme;
    pressField();
    const result = await updateSettings({ theme });
    if (result.ok) return;
    dataset.theme = before;
    toast(result.error, { tone: "error" });
  }

  return (
    <button type="button" onClick={change} className={`${FOOT} row pressable mt-2 text-ink-2 max-wide:mt-1`}>
      <span className="when-light flex items-center gap-2.5">
        <Moon aria-hidden strokeWidth={1.8} className="size-4.5" />
        <span className="max-wide:sr-only">Dark mode</span>
      </span>
      <span className="when-dark flex items-center gap-2.5">
        <Sun aria-hidden strokeWidth={1.8} className="size-4.5" />
        <span className="max-wide:sr-only">Light mode</span>
      </span>
      <span aria-hidden className={TIP}>Theme</span>
    </button>
  );
}
