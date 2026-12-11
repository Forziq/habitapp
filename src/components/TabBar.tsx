"use client";

import { Activity, CircleCheck, ListChecks, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GlassSurface } from "./GlassSurface";

const TABS = [
  { href: "/", label: "Today", match: (p: string) => p === "/", Icon: CircleCheck },
  { href: "/habits", label: "Habits", match: (p: string) => p.startsWith("/habits"), Icon: Activity },
  { href: "/tasks/inbox", label: "Tasks", match: (p: string) => p.startsWith("/tasks"), Icon: ListChecks },
  { href: "/settings", label: "Settings", match: (p: string) => p.startsWith("/settings"), Icon: Settings },
];

/** Floating glass pill on phones; a solid sidebar from 900 px. */
export function TabBar() {
  const pathname = usePathname();
  return (
    <GlassSurface
      as="nav"
      aria-label="Main"
      className="fixed inset-x-4 bottom-[calc(8px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md gap-1 rounded-full p-1 desk:glass-off desk:inset-y-0 desk:left-0 desk:right-auto desk:mx-0 desk:w-56 desk:max-w-none desk:flex-col desk:border-0 desk:border-r desk:border-separator desk:p-3 desk:pt-[calc(0.75rem+env(safe-area-inset-top))]"
    >
      <p className="text-title-2 mb-3 mt-2 hidden px-3 desk:block">Habit</p>
      {TABS.map(({ href, label, match, Icon }) => {
        const active = match(pathname);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-[52px] min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-caption font-medium desk:min-h-11 desk:flex-none desk:flex-row desk:justify-start desk:gap-3 desk:rounded-xl desk:px-3 desk:text-body ${
              active ? "bg-fill/40 text-accent-text" : "text-label-2"
            }`}
          >
            <Icon aria-hidden strokeWidth={1.75} className="size-[22px] shrink-0" />
            {label}
          </Link>
        );
      })}
    </GlassSurface>
  );
}
