"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETTINGS_PLACES } from "@/components/shell/places";

/** Desktop: the groups beside the open one, so there is no going back and forth. */
export function SettingsNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Settings sections" className="flex w-52 shrink-0 flex-col gap-1 max-desk:hidden">
      {SETTINGS_PLACES.map(({ href, label, Icon }) => {
        const active = pathname === href || (href !== "/settings" && pathname?.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            prefetch
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-field px-3 text-sm font-medium transition-colors duration-fast ${active ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-row"}`}
          >
            <Icon aria-hidden strokeWidth={1.8} className="size-4.5" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
